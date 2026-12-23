export const DEFAULT_MQTT_WSS_BROKERS = [
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
] as const;

const SHARED_TEXT_ENCODER = new TextEncoder();
const SHARED_TEXT_DECODER = new TextDecoder();

function encodeUtf8(str: string): Uint8Array {
  return SHARED_TEXT_ENCODER.encode(str);
}

function decodeUtf8(bytes: Uint8Array): string {
  return SHARED_TEXT_DECODER.decode(bytes);
}

function encodeMqttRemainingLength(length: number): number[] {
  const out: number[] = [];
  let x = length;
  do {
    let encodedByte = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) {
      encodedByte |= 128;
    }
    out.push(encodedByte);
  } while (x > 0);
  return out;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) {
    total += p.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function encodeMqttString(str: string): Uint8Array {
  const bytes = encodeUtf8(str);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function buildMqttConnectPacket(clientId: string): Uint8Array {
  const protoName = encodeMqttString('MQTT');
  const flags = new Uint8Array([
    0x04, // Protocol Level 4 (MQTT 3.1.1)
    0x02, // Clean Session
    0x00,
    0x3c, // Keep Alive = 60s
  ]);
  const payload = encodeMqttString(clientId);
  const body = concatBytes([protoName, flags, payload]);
  const remLen = new Uint8Array(encodeMqttRemainingLength(body.length));
  return concatBytes([new Uint8Array([0x10]), remLen, body]);
}

function buildMqttSubscribePacket(
  packetId: number,
  topicFilter: string,
): Uint8Array {
  const idBytes = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const topicBytes = encodeMqttString(topicFilter);
  const qosByte = new Uint8Array([0x00]);
  const body = concatBytes([idBytes, topicBytes, qosByte]);
  const remLen = new Uint8Array(encodeMqttRemainingLength(body.length));
  return concatBytes([new Uint8Array([0x82]), remLen, body]);
}

function buildMqttPublishPacket(topic: string, payloadStr: string): Uint8Array {
  const topicBytes = encodeMqttString(topic);
  const payloadBytes = encodeUtf8(payloadStr);
  const body = concatBytes([topicBytes, payloadBytes]);
  const remLen = new Uint8Array(encodeMqttRemainingLength(body.length));
  return concatBytes([new Uint8Array([0x30]), remLen, body]);
}

function buildMqttPublishBinaryPacket(
  topic: string,
  payloadBytes: Uint8Array,
): Uint8Array {
  const topicBytes = encodeMqttString(topic);
  const bodyLen = topicBytes.length + payloadBytes.length;
  const remLen = encodeMqttRemainingLength(bodyLen);
  const out = new Uint8Array(1 + remLen.length + bodyLen);
  out[0] = 0x30;
  for (let i = 0; i < remLen.length; i++) {
    out[1 + i] = remLen[i];
  }
  const topicOffset = 1 + remLen.length;
  out.set(topicBytes, topicOffset);
  out.set(payloadBytes, topicOffset + topicBytes.length);
  return out;
}

export interface MqttWssClientOptions {
  readonly brokers?: readonly string[];
  readonly autoReconnect?: boolean;
  readonly onMessage: (topic: string, payload: string) => void;
  readonly onBinaryMessage?: (topic: string, payload: Uint8Array) => void;
  readonly onReady?: (brokerUrl: string) => void;
  readonly onDisconnect?: () => void;
  readonly onSubAck?: (packetId: number) => void;
}

/**
 * Lightweight, zero-dependency MQTT 3.1.1 client over TLS WebSockets (`wss://`).
 * Works behind Symmetric NAT, CGNAT, 4G/5G hotspots, VPNs, and strict firewalls.
 */
export class MqttWssClient {
  private readonly brokers: readonly string[];
  private readonly autoReconnect: boolean;
  private readonly onMessage: (topic: string, payload: string) => void;
  private readonly onBinaryMessage?: (topic: string, payload: Uint8Array) => void;
  private readonly onReady?: (brokerUrl: string) => void;
  private readonly onDisconnect?: () => void;
  private readonly onSubAck?: (packetId: number) => void;

  private ws: WebSocket | null = null;
  private brokerIdx = 0;
  private currentBrokerUrl = '';
  private connected = false;
  private destroyed = false;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private nextPacketId = 1;
  private readonly subscriptions = new Set<string>();
  private rxBuffer: Uint8Array = new Uint8Array(0);

  constructor(options: MqttWssClientOptions) {
    this.brokers =
      options.brokers && options.brokers.length > 0
        ? options.brokers
        : DEFAULT_MQTT_WSS_BROKERS;
    this.autoReconnect = options.autoReconnect ?? true;
    this.onMessage = options.onMessage;
    this.onBinaryMessage = options.onBinaryMessage;
    this.onReady = options.onReady;
    this.onDisconnect = options.onDisconnect;
    this.onSubAck = options.onSubAck;

    this.connect();
  }

  public isConnected(): boolean {
    return (
      this.connected &&
      this.ws !== null &&
      this.ws.readyState === WebSocket.OPEN
    );
  }

  public getBrokerUrl(): string {
    return this.currentBrokerUrl;
  }

  public getBufferedAmount(): number {
    return this.ws ? this.ws.bufferedAmount : 0;
  }

  public subscribe(topicFilter: string): number {
    this.subscriptions.add(topicFilter);
    const pid = this.nextPacketId;
    this.nextPacketId = (this.nextPacketId % 65000) + 1;
    if (this.isConnected() && this.ws) {
      try {
        this.ws.send(buildMqttSubscribePacket(pid, topicFilter));
      } catch {
        // Ignore send failure
      }
    }
    return pid;
  }

  public publish(topic: string, payload: string): boolean {
    if (!this.isConnected() || !this.ws) {
      return false;
    }
    try {
      this.ws.send(buildMqttPublishPacket(topic, payload));
      return true;
    } catch {
      return false;
    }
  }

  public publishBinary(topic: string, payload: Uint8Array): boolean {
    if (!this.isConnected() || !this.ws) {
      return false;
    }
    try {
      this.ws.send(buildMqttPublishBinaryPacket(topic, payload));
      return true;
    } catch {
      return false;
    }
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.connected = false;
    this.subscriptions.clear();
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }

  private connect(): void {
    if (this.destroyed || typeof WebSocket === 'undefined') {
      return;
    }

    const url = this.brokers[this.brokerIdx % this.brokers.length];
    this.currentBrokerUrl = url;

    try {
      const ws = new WebSocket(url, ['mqtt']);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      this.rxBuffer = new Uint8Array(0);

      ws.onopen = () => {
        if (this.destroyed || this.ws !== ws) {
          return;
        }
        const clientId = `flw_${Math.random().toString(36).slice(2, 12)}_${Date.now().toString(36).slice(-4)}`;
        try {
          ws.send(buildMqttConnectPacket(clientId));
        } catch {
          // Ignore
        }
      };

      ws.onmessage = (event: MessageEvent) => {
        if (this.destroyed || !(event.data instanceof ArrayBuffer)) {
          return;
        }
        const incoming = new Uint8Array(event.data);
        // Fast path: avoid buffer allocation/copy when previous buffer is empty (99% of frames)
        this.rxBuffer =
          this.rxBuffer.length === 0
            ? incoming
            : concatBytes([this.rxBuffer, incoming]);
        this.drainPackets();
      };

      ws.onerror = () => {
        // Handled cleanly in onclose
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
        }
        const wasConnected = this.connected;
        this.connected = false;
        if (this.pingTimer !== null) {
          window.clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (wasConnected) {
          this.onDisconnect?.();
        }
        if (!this.destroyed && this.autoReconnect) {
          this.brokerIdx = (this.brokerIdx + 1) % this.brokers.length;
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
          }, 3000);
        }
      };
    } catch {
      if (!this.destroyed && this.autoReconnect) {
        this.brokerIdx = (this.brokerIdx + 1) % this.brokers.length;
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          this.connect();
        }, 4000);
      }
    }
  }

  private drainPackets(): void {
    while (this.rxBuffer.length >= 2) {
      const packetType = (this.rxBuffer[0] >> 4) & 0x0f;
      let multiplier = 1;
      let remLen = 0;
      let idx = 1;
      let lengthComplete = false;

      while (idx < this.rxBuffer.length) {
        const byte = this.rxBuffer[idx];
        remLen += (byte & 0x7f) * multiplier;
        idx++;
        if ((byte & 0x80) === 0) {
          lengthComplete = true;
          break;
        }
        multiplier *= 128;
        if (multiplier > 128 * 128 * 128) {
          this.rxBuffer = new Uint8Array(0);
          return;
        }
      }

      if (!lengthComplete || this.rxBuffer.length < idx + remLen) {
        return;
      }

      const body = this.rxBuffer.subarray(idx, idx + remLen);
      const flags = this.rxBuffer[0] & 0x0f;
      this.rxBuffer = this.rxBuffer.subarray(idx + remLen);

      if (packetType === 2) {
        // CONNACK
        if (body.length >= 2 && body[1] === 0) {
          this.connected = true;
          for (const topicFilter of this.subscriptions) {
            const pid = this.nextPacketId;
            this.nextPacketId = (this.nextPacketId % 65000) + 1;
            try {
              this.ws?.send(buildMqttSubscribePacket(pid, topicFilter));
            } catch {
              // Ignore
            }
          }
          if (this.pingTimer !== null) {
            window.clearInterval(this.pingTimer);
          }
          this.pingTimer = window.setInterval(() => {
            if (this.isConnected() && this.ws) {
              try {
                this.ws.send(new Uint8Array([0xc0, 0x00])); // PINGREQ
              } catch {
                // Ignore
              }
            }
          }, 25000);
          this.onReady?.(this.currentBrokerUrl);
        }
      } else if (packetType === 9) {
        // SUBACK
        if (body.length >= 2) {
          const pid = (body[0] << 8) | body[1];
          this.onSubAck?.(pid);
        }
      } else if (packetType === 3) {
        // PUBLISH
        if (body.length < 2) {
          continue;
        }
        const topicLen = (body[0] << 8) | body[1];
        if (body.length < 2 + topicLen) {
          continue;
        }
        const topic = decodeUtf8(body.subarray(2, 2 + topicLen));
        const qos = (flags >> 1) & 0x03;
        const payloadOffset = 2 + topicLen + (qos > 0 ? 2 : 0);
        if (payloadOffset > body.length) {
          continue;
        }
        const rawPayload = body.subarray(payloadOffset);
        if (
          this.onBinaryMessage &&
          rawPayload.length > 0 &&
          rawPayload[0] === 0xfd
        ) {
          this.onBinaryMessage(topic, rawPayload);
        } else {
          const payload = decodeUtf8(rawPayload);
          this.onMessage(topic, payload);
        }
      }
    }
  }
}
