import type { NetMessage, RtcSignalPayload } from './protocol';
import { SHARED_ICE_SERVERS, type NetConnection } from './Transport';

export interface RtcFastOverlayOptions {
  /** True on the side that initiates the SDP offer (Host). */
  readonly initiator: boolean;
  /** Sends an RTC_SIGNAL control packet over the existing transport. */
  readonly sendSignal: (signal: RtcSignalPayload) => void;
  /** Called when a binary packet arrives over the unordered UDP-like fast DataChannel. */
  readonly onFastBinary: (data: Uint8Array) => void;
  /** Called when a reliable control message arrives over the direct P2P ctrl DataChannel. */
  readonly onDirectControl?: (msg: NetMessage) => void;
  /** Called whenever fast/direct P2P channel availability changes. */
  readonly onStateChange?: () => void;
}

/**
 * In-band native WebRTC Dual-Channel Overlay (`RTCPeerConnection`):
 * - Opens an UNORDERED, UNRELIABLE binary DataChannel (`ordered: false, maxRetransmits: 0`)
 *   to eliminate SCTP Head-of-Line blocking for high-frequency inputs, snapshots & pings.
 * - Opens a RELIABLE ordered control DataChannel so MQTT Relay clients automatically upgrade
 *   to direct P2P WebRTC in the background with ZERO disconnect or gameplay interruption!
 */
export class RtcFastChannelOverlay {
  private readonly options: RtcFastOverlayOptions;
  private pc: RTCPeerConnection | null = null;
  private fastChannel: RTCDataChannel | null = null;
  private ctrlChannel: RTCDataChannel | null = null;
  private pendingRemoteCandidates: RTCIceCandidateInit[] = [];
  private remoteDescSet = false;
  private fastOpen = false;
  private ctrlOpen = false;
  private attempting = false;
  private destroyed = false;

  constructor(options: RtcFastOverlayOptions) {
    this.options = options;
  }

  public isFastOpen(): boolean {
    return (
      !this.destroyed &&
      this.fastOpen &&
      this.fastChannel !== null &&
      this.fastChannel.readyState === 'open'
    );
  }

  public isCtrlOpen(): boolean {
    return (
      !this.destroyed &&
      this.ctrlOpen &&
      this.ctrlChannel !== null &&
      this.ctrlChannel.readyState === 'open'
    );
  }

  public isAttempting(): boolean {
    return this.attempting && !this.fastOpen && !this.destroyed;
  }

  public getBufferedAmount(): number {
    return this.fastChannel ? this.fastChannel.bufferedAmount : 0;
  }

  /** Initiates the in-band WebRTC offer (called on Host side for non-local clients). */
  public startOffer(): void {
    if (
      this.destroyed ||
      !this.options.initiator ||
      typeof RTCPeerConnection === 'undefined'
    ) {
      return;
    }
    this.ensurePeerConnection();
    const pc = this.pc;
    if (!pc) {
      return;
    }

    this.attempting = true;
    this.options.onStateChange?.();

    const fast = pc.createDataChannel('fast', {
      ordered: false,
      maxRetransmits: 0,
    });
    this.attachFastChannel(fast);

    const ctrl = pc.createDataChannel('ctrl', {
      ordered: true,
    });
    this.attachCtrlChannel(ctrl);

    void pc
      .createOffer()
      .then((offer) => {
        if (this.destroyed || this.pc !== pc) return;
        return pc.setLocalDescription(offer).then(() => {
          if (this.destroyed || !offer.sdp) return;
          this.options.sendSignal({ kind: 'offer', sdp: offer.sdp });
        });
      })
      .catch(() => {
        this.attempting = false;
        this.options.onStateChange?.();
      });
  }

  /** Handles an incoming `RTC_SIGNAL` from the remote peer. */
  public handleSignal(signal: RtcSignalPayload): void {
    if (this.destroyed || typeof RTCPeerConnection === 'undefined') {
      return;
    }

    if (signal.kind === 'offer' && signal.sdp) {
      this.ensurePeerConnection();
      const pc = this.pc;
      if (!pc) return;
      this.attempting = true;
      this.options.onStateChange?.();

      void pc
        .setRemoteDescription({ type: 'offer', sdp: signal.sdp })
        .then(() => {
          if (this.destroyed || this.pc !== pc) return;
          this.remoteDescSet = true;
          this.flushPendingCandidates();
          return pc.createAnswer();
        })
        .then((answer) => {
          if (!answer || this.destroyed || this.pc !== pc) return;
          return pc.setLocalDescription(answer).then(() => {
            if (this.destroyed || !answer.sdp) return;
            this.options.sendSignal({ kind: 'answer', sdp: answer.sdp });
          });
        })
        .catch(() => {
          this.attempting = false;
          this.options.onStateChange?.();
        });
      return;
    }

    if (signal.kind === 'answer' && signal.sdp && this.pc) {
      const pc = this.pc;
      void pc
        .setRemoteDescription({ type: 'answer', sdp: signal.sdp })
        .then(() => {
          if (this.destroyed || this.pc !== pc) return;
          this.remoteDescSet = true;
          this.flushPendingCandidates();
        })
        .catch(() => {
          this.attempting = false;
          this.options.onStateChange?.();
        });
      return;
    }

    if (signal.kind === 'ice' && signal.candidate) {
      if (this.pc && this.remoteDescSet) {
        void this.pc.addIceCandidate(signal.candidate).catch(() => {
          // Ignore stale ICE candidate
        });
      } else if (this.pendingRemoteCandidates.length < 64) {
        this.pendingRemoteCandidates.push(signal.candidate);
      }
    }
  }

  /** Sends volatile binary bytes over the unordered/unreliable UDP-like channel. */
  public sendFastBinary(data: Uint8Array): boolean {
    if (!this.isFastOpen() || !this.fastChannel) {
      return false;
    }
    try {
      const view =
        data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
          ? data
          : data.slice();
      this.fastChannel.send(view as Uint8Array<ArrayBuffer>);
      return true;
    } catch {
      return false;
    }
  }

  /** Sends a reliable control message over the upgraded direct P2P channel if open. */
  public sendDirectControl(msg: NetMessage): boolean {
    if (!this.isCtrlOpen() || !this.ctrlChannel) {
      return false;
    }
    try {
      this.ctrlChannel.send(JSON.stringify(msg));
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
    this.fastOpen = false;
    this.ctrlOpen = false;
    this.attempting = false;
    this.pendingRemoteCandidates.length = 0;

    if (this.fastChannel) {
      this.fastChannel.onopen = null;
      this.fastChannel.onmessage = null;
      this.fastChannel.onclose = null;
      this.fastChannel.onerror = null;
      try {
        this.fastChannel.close();
      } catch {
        // Ignore
      }
      this.fastChannel = null;
    }
    if (this.ctrlChannel) {
      this.ctrlChannel.onopen = null;
      this.ctrlChannel.onmessage = null;
      this.ctrlChannel.onclose = null;
      this.ctrlChannel.onerror = null;
      try {
        this.ctrlChannel.close();
      } catch {
        // Ignore
      }
      this.ctrlChannel = null;
    }
    if (this.pc) {
      this.pc.onicecandidate = null;
      this.pc.ondatachannel = null;
      this.pc.onconnectionstatechange = null;
      try {
        this.pc.close();
      } catch {
        // Ignore
      }
      this.pc = null;
    }
  }

  private ensurePeerConnection(): void {
    if (this.pc || this.destroyed) {
      return;
    }
    try {
      const pc = new RTCPeerConnection({ iceServers: SHARED_ICE_SERVERS });
      this.pc = pc;

      pc.onicecandidate = (ev) => {
        if (this.destroyed || !ev.candidate) {
          return;
        }
        this.options.sendSignal({
          kind: 'ice',
          candidate: ev.candidate.toJSON(),
        });
      };

      pc.ondatachannel = (ev) => {
        if (this.destroyed) {
          return;
        }
        if (ev.channel.label === 'fast') {
          this.attachFastChannel(ev.channel);
        } else if (ev.channel.label === 'ctrl') {
          this.attachCtrlChannel(ev.channel);
        }
      };

      pc.onconnectionstatechange = () => {
        if (this.destroyed || this.pc !== pc) {
          return;
        }
        const st = pc.connectionState;
        if (st === 'failed' || st === 'closed' || st === 'disconnected') {
          this.fastOpen = false;
          this.ctrlOpen = false;
          this.attempting = false;
          this.options.onStateChange?.();
        }
      };
    } catch {
      this.pc = null;
      this.attempting = false;
    }
  }

  private attachFastChannel(ch: RTCDataChannel): void {
    this.fastChannel = ch;
    ch.binaryType = 'arraybuffer';
    ch.onopen = () => {
      if (this.destroyed) return;
      this.fastOpen = true;
      this.attempting = false;
      this.options.onStateChange?.();
    };
    ch.onclose = () => {
      this.fastOpen = false;
      this.options.onStateChange?.();
    };
    ch.onerror = () => {
      this.fastOpen = false;
      this.options.onStateChange?.();
    };
    ch.onmessage = (ev: MessageEvent) => {
      if (this.destroyed) return;
      if (ev.data instanceof ArrayBuffer) {
        this.options.onFastBinary(new Uint8Array(ev.data));
      } else if (ev.data instanceof Uint8Array) {
        this.options.onFastBinary(ev.data);
      }
    };
  }

  private attachCtrlChannel(ch: RTCDataChannel): void {
    this.ctrlChannel = ch;
    ch.onopen = () => {
      if (this.destroyed) return;
      this.ctrlOpen = true;
      this.options.onStateChange?.();
    };
    ch.onclose = () => {
      this.ctrlOpen = false;
      this.options.onStateChange?.();
    };
    ch.onerror = () => {
      this.ctrlOpen = false;
      this.options.onStateChange?.();
    };
    ch.onmessage = (ev: MessageEvent) => {
      if (this.destroyed || typeof ev.data !== 'string') return;
      try {
        const msg = JSON.parse(ev.data) as NetMessage;
        this.options.onDirectControl?.(msg);
      } catch {
        // Ignore malformed control packet
      }
    };
  }

  private flushPendingCandidates(): void {
    if (!this.pc || !this.remoteDescSet) {
      return;
    }
    const list = this.pendingRemoteCandidates.splice(0);
    for (let i = 0; i < list.length; i++) {
      void this.pc.addIceCandidate(list[i]).catch(() => {
        // Ignore
      });
    }
  }
}

/**
 * Helper wrapper that routes sends through the RtcFastChannelOverlay when open,
 * and falls back seamlessly to the underlying NetConnection (PeerJS / Local / MQTT Relay).
 */
export function sendControlPreferred(
  conn: NetConnection,
  overlay: RtcFastChannelOverlay | null,
  msg: NetMessage,
): void {
  // Never route RTC_SIGNAL over the overlay itself while negotiating
  if (
    msg.type !== 'RTC_SIGNAL' &&
    conn.kind === 'relay' &&
    overlay?.isCtrlOpen() &&
    overlay.sendDirectControl(msg)
  ) {
    return;
  }
  conn.send(msg);
}

export function sendBinaryPreferred(
  conn: NetConnection,
  overlay: RtcFastChannelOverlay | null,
  data: Uint8Array,
): void {
  if (overlay?.isFastOpen() && overlay.sendFastBinary(data)) {
    return;
  }
  conn.sendFastBinary(data);
}

export function getEffectiveBufferedAmount(
  conn: NetConnection,
  overlay: RtcFastChannelOverlay | null,
): number {
  if (overlay?.isFastOpen()) {
    return overlay.getBufferedAmount();
  }
  return conn.getBufferedAmount();
}
