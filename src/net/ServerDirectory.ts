import { normalizeJoinCode, type ServerListing } from './protocol';

const LOCAL_LOBBY_CHANNEL = 'flowerio-lobby-v1';
const LOCAL_SERVERS_STORAGE_KEY = 'flowerio_local_servers_v1';
const RECENT_SERVERS_STORAGE_KEY = 'flowerio_recent_servers_v1';
const MAX_RECENT_SERVERS = 8;
const LOCAL_SERVER_TTL_MS = 7000;
const ONLINE_SERVER_TTL_MS = 16000;
const ANNOUNCE_INTERVAL_MS = 2500;
const MQTT_TOPIC_PREFIX = 'flowerio/v1/servers/';
const MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

type LobbyChannelMessage =
  | { readonly type: 'ANNOUNCE'; readonly listing: PublishedServerRecord }
  | { readonly type: 'REMOVE'; readonly joinCode: string }
  | { readonly type: 'DISCOVER' };

export interface PublishedServerRecord {
  readonly joinCode: string;
  readonly serverName: string;
  readonly hostName: string;
  readonly playerCount: number;
  readonly playerLimit: number;
  readonly hasPassword: boolean;
  readonly updatedAt: number;
}

function encodeUtf8(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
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
  const variableAndPayload = concatBytes([protoName, flags, payload]);
  const remLen = new Uint8Array(
    encodeMqttRemainingLength(variableAndPayload.length),
  );
  return concatBytes([new Uint8Array([0x10]), remLen, variableAndPayload]);
}

function buildMqttSubscribePacket(packetId: number, topicFilter: string): Uint8Array {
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

/**
 * Minimal silent MQTT-over-WSS client used ONLY for public server browser listings.
 * Never throws or disrupts gameplay if the user is offline or brokers are blocked.
 */
class SilentPublicDiscoveryBroker {
  private ws: WebSocket | null = null;
  private brokerIdx = 0;
  private connected = false;
  private destroyed = false;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private rxBuffer: Uint8Array = new Uint8Array(0);
  private readonly onPublish: (topic: string, payload: string) => void;
  private readonly onReady?: () => void;

  constructor(
    onPublish: (topic: string, payload: string) => void,
    onReady?: () => void,
  ) {
    this.onPublish = onPublish;
    this.onReady = onReady;
    this.connect();
  }

  public isConnected(): boolean {
    return this.connected && this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public publish(topic: string, payload: string): void {
    if (!this.isConnected() || !this.ws) {
      return;
    }
    try {
      this.ws.send(buildMqttPublishPacket(topic, payload));
    } catch {
      // Ignore silent send failure
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.connected = false;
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

    const url = MQTT_BROKERS[this.brokerIdx % MQTT_BROKERS.length];
    try {
      const ws = new WebSocket(url, ['mqtt']);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      this.rxBuffer = new Uint8Array(0);

      ws.onopen = () => {
        if (this.destroyed || this.ws !== ws) {
          return;
        }
        const clientId = `flw_${Math.random().toString(36).slice(2, 12)}`;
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
        this.rxBuffer = concatBytes([this.rxBuffer, incoming]);
        this.drainPackets();
      };

      ws.onerror = () => {
        // Silent fallback
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
        }
        this.connected = false;
        if (this.pingTimer !== null) {
          window.clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (!this.destroyed) {
          this.brokerIdx = (this.brokerIdx + 1) % MQTT_BROKERS.length;
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
          }, 8000);
        }
      };
    } catch {
      // Silent fallback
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
          try {
            this.ws?.send(buildMqttSubscribePacket(1, `${MQTT_TOPIC_PREFIX}+`));
          } catch {
            // Ignore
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
          this.onReady?.();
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
        const payload = decodeUtf8(body.subarray(payloadOffset));
        this.onPublish(topic, payload);
      }
    }
  }
}

export type ServerDirectoryListener = () => void;

/**
 * Maintains a live merged list of discoverable servers:
 * 1. Local same-origin servers (BroadcastChannel + localStorage) — instant & offline-capable
 * 2. Online public servers (silent MQTT-over-WSS heartbeats) — cross-computer discovery
 * 3. Recent servers joined by this player (persisted in localStorage)
 */
export class ServerDirectory {
  private readonly listeners = new Set<ServerDirectoryListener>();
  private readonly localServers = new Map<string, ServerListing>();
  private readonly onlineServers = new Map<string, ServerListing>();
  private recentServers: ServerListing[] = [];

  private localChannel: BroadcastChannel | null = null;
  private publicBroker: SilentPublicDiscoveryBroker | null = null;
  private hostedRecordProvider: (() => PublishedServerRecord | null) | null = null;
  private hostedPublicFlag = false;
  private hostedJoinCode: string | null = null;
  private announceTimer: number | null = null;
  private pruneTimer: number | null = null;
  private destroyed = false;

  constructor() {
    this.recentServers = this.loadRecentServers();
    this.initLocalLobby();
    this.initPublicBroker();

    this.pruneTimer = window.setInterval(() => {
      this.pruneExpired();
    }, 2000);
  }

  public subscribe(listener: ServerDirectoryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public refresh(): void {
    this.loadLocalStorageServers();
    try {
      const msg: LobbyChannelMessage = { type: 'DISCOVER' };
      this.localChannel?.postMessage(msg);
    } catch {
      // Ignore
    }
    this.pruneExpired();
    this.notify();
  }

  public getListings(): ServerListing[] {
    const merged = new Map<string, ServerListing>();

    // Online public servers first
    for (const [code, entry] of this.onlineServers) {
      merged.set(code, entry);
    }
    // Local servers take priority over online duplicate of the same code
    for (const [code, entry] of this.localServers) {
      merged.set(code, entry);
    }
    // Recent servers fill in if not currently live-discovered
    for (const entry of this.recentServers) {
      if (!merged.has(entry.joinCode)) {
        merged.set(entry.joinCode, entry);
      }
    }

    const orderWeight = (src: ServerListing['source']): number =>
      src === 'local' ? 0 : src === 'online' ? 1 : 2;

    return Array.from(merged.values()).sort((a, b) => {
      const diff = orderWeight(a.source) - orderWeight(b.source);
      if (diff !== 0) {
        return diff;
      }
      return b.updatedAt - a.updatedAt;
    });
  }

  public recordRecentServer(info: {
    joinCode: string;
    serverName: string;
    hostName: string;
    playerCount: number;
    playerLimit: number;
    hasPassword: boolean;
  }): void {
    const code = normalizeJoinCode(info.joinCode);
    if (!code) {
      return;
    }
    const nextEntry: ServerListing = {
      joinCode: code,
      serverName: info.serverName,
      hostName: info.hostName,
      playerCount: info.playerCount,
      playerLimit: info.playerLimit,
      hasPassword: info.hasPassword,
      source: 'recent',
      updatedAt: Date.now(),
    };
    this.recentServers = [
      nextEntry,
      ...this.recentServers.filter((s) => s.joinCode !== code),
    ].slice(0, MAX_RECENT_SERVERS);
    this.saveRecentServers();
    this.notify();
  }

  public startAdvertising(
    provider: () => PublishedServerRecord | null,
    isPublic: boolean,
  ): void {
    this.stopAdvertising();
    this.hostedRecordProvider = provider;
    this.hostedPublicFlag = isPublic;

    const initial = provider();
    this.hostedJoinCode = initial ? normalizeJoinCode(initial.joinCode) : null;

    this.broadcastHostedOnce();
    this.announceTimer = window.setInterval(() => {
      this.broadcastHostedOnce();
    }, ANNOUNCE_INTERVAL_MS);
  }

  public updateAdvertisingVisibility(isPublic: boolean): void {
    if (this.hostedPublicFlag && !isPublic && this.hostedJoinCode) {
      this.removeHostedListing(this.hostedJoinCode);
    }
    this.hostedPublicFlag = isPublic;
    this.broadcastHostedOnce();
  }

  public stopAdvertising(): void {
    if (this.announceTimer !== null) {
      window.clearInterval(this.announceTimer);
      this.announceTimer = null;
    }
    if (this.hostedJoinCode) {
      this.removeHostedListing(this.hostedJoinCode);
      this.hostedJoinCode = null;
    }
    this.hostedRecordProvider = null;
    this.hostedPublicFlag = false;
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.stopAdvertising();
    if (this.pruneTimer !== null) {
      window.clearInterval(this.pruneTimer);
      this.pruneTimer = null;
    }
    if (this.localChannel) {
      this.localChannel.onmessage = null;
      this.localChannel.close();
      this.localChannel = null;
    }
    this.publicBroker?.destroy();
    this.publicBroker = null;
    this.listeners.clear();
  }

  private broadcastHostedOnce(): void {
    if (!this.hostedRecordProvider) {
      return;
    }
    const record = this.hostedRecordProvider();
    if (!record) {
      return;
    }
    const code = normalizeJoinCode(record.joinCode);
    this.hostedJoinCode = code;

    if (!this.hostedPublicFlag) {
      return;
    }

    const freshRecord: PublishedServerRecord = {
      ...record,
      joinCode: code,
      updatedAt: Date.now(),
    };

    // 1. Local BroadcastChannel + localStorage
    try {
      const msg: LobbyChannelMessage = { type: 'ANNOUNCE', listing: freshRecord };
      this.localChannel?.postMessage(msg);
    } catch {
      // Ignore
    }
    this.upsertLocalStorageRecord(freshRecord);

    // 2. Online public broker
    this.publicBroker?.publish(
      `${MQTT_TOPIC_PREFIX}${code}`,
      JSON.stringify(freshRecord),
    );
  }

  private removeHostedListing(joinCode: string): void {
    const code = normalizeJoinCode(joinCode);
    if (!code) {
      return;
    }
    this.localServers.delete(code);
    this.onlineServers.delete(code);
    try {
      const msg: LobbyChannelMessage = { type: 'REMOVE', joinCode: code };
      this.localChannel?.postMessage(msg);
    } catch {
      // Ignore
    }
    this.removeLocalStorageRecord(code);
    this.publicBroker?.publish(`${MQTT_TOPIC_PREFIX}${code}`, '');
    this.notify();
  }

  private initLocalLobby(): void {
    this.loadLocalStorageServers();
    if (typeof BroadcastChannel === 'undefined') {
      return;
    }
    try {
      const ch = new BroadcastChannel(LOCAL_LOBBY_CHANNEL);
      this.localChannel = ch;
      ch.onmessage = (event: MessageEvent<unknown>) => {
        if (this.destroyed || !event.data || typeof event.data !== 'object') {
          return;
        }
        const msg = event.data as LobbyChannelMessage;
        if (msg.type === 'DISCOVER') {
          if (this.hostedPublicFlag) {
            this.broadcastHostedOnce();
          }
          return;
        }
        if (msg.type === 'REMOVE') {
          const code = normalizeJoinCode(msg.joinCode);
          if (this.localServers.delete(code)) {
            this.notify();
          }
          return;
        }
        if (msg.type === 'ANNOUNCE' && msg.listing) {
          this.ingestListing(msg.listing, 'local');
        }
      };
      // Ask any already-open host tabs to announce themselves immediately
      ch.postMessage({ type: 'DISCOVER' } satisfies LobbyChannelMessage);
    } catch {
      this.localChannel = null;
    }
  }

  private initPublicBroker(): void {
    this.publicBroker = new SilentPublicDiscoveryBroker(
      (topic, payload) => {
        if (!topic.startsWith(MQTT_TOPIC_PREFIX)) {
          return;
        }
        const code = normalizeJoinCode(topic.slice(MQTT_TOPIC_PREFIX.length));
        if (!code) {
          return;
        }
        if (!payload.trim()) {
          if (this.onlineServers.delete(code)) {
            this.notify();
          }
          return;
        }
        try {
          const parsed = JSON.parse(payload) as Partial<PublishedServerRecord>;
          if (
            typeof parsed.serverName === 'string' &&
            typeof parsed.hostName === 'string' &&
            typeof parsed.playerCount === 'number' &&
            typeof parsed.playerLimit === 'number'
          ) {
            this.ingestListing(
              {
                joinCode: code,
                serverName: parsed.serverName.slice(0, 32),
                hostName: parsed.hostName.slice(0, 20),
                playerCount: Math.max(1, Math.round(parsed.playerCount)),
                playerLimit: Math.max(2, Math.round(parsed.playerLimit)),
                hasPassword: Boolean(parsed.hasPassword),
                updatedAt: Date.now(),
              },
              'online',
            );
          }
        } catch {
          // Ignore malformed third-party messages
        }
      },
      () => {
        if (this.hostedPublicFlag) {
          this.broadcastHostedOnce();
        }
      },
    );
  }

  private ingestListing(
    record: PublishedServerRecord,
    source: 'local' | 'online',
  ): void {
    const code = normalizeJoinCode(record.joinCode);
    if (!code) {
      return;
    }
    const listing: ServerListing = {
      joinCode: code,
      serverName: record.serverName,
      hostName: record.hostName,
      playerCount: record.playerCount,
      playerLimit: record.playerLimit,
      hasPassword: record.hasPassword,
      source,
      updatedAt: Date.now(),
    };
    const targetMap = source === 'local' ? this.localServers : this.onlineServers;
    targetMap.set(code, listing);
    this.notify();
  }

  private pruneExpired(): void {
    const now = Date.now();
    let changed = false;

    for (const [code, entry] of this.localServers) {
      if (now - entry.updatedAt > LOCAL_SERVER_TTL_MS) {
        this.localServers.delete(code);
        changed = true;
      }
    }
    for (const [code, entry] of this.onlineServers) {
      if (now - entry.updatedAt > ONLINE_SERVER_TTL_MS) {
        this.onlineServers.delete(code);
        changed = true;
      }
    }

    if (changed) {
      this.notify();
    }
  }

  private loadLocalStorageServers(): void {
    try {
      const raw = window.localStorage.getItem(LOCAL_SERVERS_STORAGE_KEY);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as Record<string, PublishedServerRecord>;
      const now = Date.now();
      for (const [key, rec] of Object.entries(parsed)) {
        if (rec && typeof rec.updatedAt === 'number' && now - rec.updatedAt <= LOCAL_SERVER_TTL_MS) {
          const code = normalizeJoinCode(rec.joinCode || key);
          if (code) {
            this.localServers.set(code, {
              joinCode: code,
              serverName: rec.serverName,
              hostName: rec.hostName,
              playerCount: rec.playerCount,
              playerLimit: rec.playerLimit,
              hasPassword: Boolean(rec.hasPassword),
              source: 'local',
              updatedAt: rec.updatedAt,
            });
          }
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  private upsertLocalStorageRecord(record: PublishedServerRecord): void {
    try {
      const raw = window.localStorage.getItem(LOCAL_SERVERS_STORAGE_KEY);
      const map: Record<string, PublishedServerRecord> = raw
        ? (JSON.parse(raw) as Record<string, PublishedServerRecord>)
        : {};
      const now = Date.now();
      for (const [k, v] of Object.entries(map)) {
        if (!v || now - v.updatedAt > LOCAL_SERVER_TTL_MS) {
          delete map[k];
        }
      }
      map[record.joinCode] = record;
      window.localStorage.setItem(LOCAL_SERVERS_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage errors
    }
  }

  private removeLocalStorageRecord(joinCode: string): void {
    try {
      const raw = window.localStorage.getItem(LOCAL_SERVERS_STORAGE_KEY);
      if (!raw) {
        return;
      }
      const map = JSON.parse(raw) as Record<string, PublishedServerRecord>;
      delete map[joinCode];
      window.localStorage.setItem(LOCAL_SERVERS_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage errors
    }
  }

  private loadRecentServers(): ServerListing[] {
    try {
      const raw = window.localStorage.getItem(RECENT_SERVERS_STORAGE_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed
        .filter((x): x is ServerListing => Boolean(x && typeof x.joinCode === 'string'))
        .slice(0, MAX_RECENT_SERVERS)
        .map((x) => ({ ...x, source: 'recent' as const }));
    } catch {
      return [];
    }
  }

  private saveRecentServers(): void {
    try {
      window.localStorage.setItem(
        RECENT_SERVERS_STORAGE_KEY,
        JSON.stringify(this.recentServers),
      );
    } catch {
      // Ignore storage errors
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}
