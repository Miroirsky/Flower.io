import Peer, { type DataConnection } from 'peerjs';
import { codeToPeerId, normalizeJoinCode, type NetMessage } from './protocol';

const LOCAL_NET_CHANNEL_NAME = 'flowerio-net-v1';

const PEER_OPTIONS = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
    ],
  },
};

export interface NetConnection {
  readonly id: string;
  readonly kind: 'peerjs' | 'local';
  isOpen(): boolean;
  send(msg: NetMessage): void;
  close(): void;
  onMessage(cb: (msg: NetMessage) => void): void;
  onClose(cb: () => void): void;
}

export interface HostTransportStatus {
  readonly localReady: boolean;
  readonly onlineReady: boolean;
  readonly onlineError: string | null;
}

type LocalEnvelope =
  | {
      readonly kind: 'LOCAL_PING';
      readonly joinCode: string;
      readonly clientId: string;
    }
  | {
      readonly kind: 'LOCAL_PONG';
      readonly joinCode: string;
      readonly hostToken: string;
      readonly clientId: string;
    }
  | {
      readonly kind: 'LOCAL_CONNECT';
      readonly joinCode: string;
      readonly clientId: string;
    }
  | {
      readonly kind: 'LOCAL_CONNECTED';
      readonly joinCode: string;
      readonly hostToken: string;
      readonly clientId: string;
    }
  | {
      readonly kind: 'LOCAL_DATA';
      readonly joinCode: string;
      readonly from: string;
      readonly to: string;
      readonly payload: NetMessage;
    }
  | {
      readonly kind: 'LOCAL_CLOSE';
      readonly joinCode: string;
      readonly from: string;
      readonly to: string;
    };

function createUniqueToken(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

function createBroadcastChannelSafe(name: string): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') {
    return null;
  }
  try {
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
}

class PeerJsConnection implements NetConnection {
  public readonly id: string;
  public readonly kind = 'peerjs' as const;

  private readonly conn: DataConnection;
  private readonly messageListeners = new Set<(msg: NetMessage) => void>();
  private readonly closeListeners = new Set<() => void>();
  private open = true;
  private closed = false;

  constructor(id: string, conn: DataConnection) {
    this.id = id;
    this.conn = conn;
    this.open = conn.open;

    conn.on('open', () => {
      this.open = true;
    });
    conn.on('data', (raw: unknown) => {
      if (this.closed || !raw || typeof raw !== 'object') {
        return;
      }
      const msg = raw as NetMessage;
      for (const listener of this.messageListeners) {
        listener(msg);
      }
    });
    conn.on('close', () => {
      this.handleClosed();
    });
    conn.on('error', () => {
      this.handleClosed();
    });
  }

  public isOpen(): boolean {
    return !this.closed && this.open && this.conn.open;
  }

  public send(msg: NetMessage): void {
    if (this.closed || !this.conn.open) {
      return;
    }
    try {
      this.conn.send(msg);
    } catch {
      this.handleClosed();
    }
  }

  public close(): void {
    if (this.closed) {
      return;
    }
    try {
      this.conn.close();
    } catch {
      // Ignore close errors
    }
    this.handleClosed();
  }

  public onMessage(cb: (msg: NetMessage) => void): void {
    this.messageListeners.add(cb);
  }

  public onClose(cb: () => void): void {
    this.closeListeners.add(cb);
  }

  private handleClosed(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.open = false;
    for (const listener of this.closeListeners) {
      listener();
    }
    this.messageListeners.clear();
    this.closeListeners.clear();
  }
}

class LocalBroadcastConnection implements NetConnection {
  public readonly id: string;
  public readonly kind = 'local' as const;

  private readonly channel: BroadcastChannel;
  private readonly joinCode: string;
  private readonly localId: string;
  private readonly remoteId: string;
  private readonly messageListeners = new Set<(msg: NetMessage) => void>();
  private readonly closeListeners = new Set<() => void>();
  private readonly onDestroySelf?: () => void;
  private closed = false;

  constructor(
    id: string,
    channel: BroadcastChannel,
    joinCode: string,
    localId: string,
    remoteId: string,
    onDestroySelf?: () => void,
  ) {
    this.id = id;
    this.channel = channel;
    this.joinCode = joinCode;
    this.localId = localId;
    this.remoteId = remoteId;
    this.onDestroySelf = onDestroySelf;
  }

  public isOpen(): boolean {
    return !this.closed;
  }

  public deliverIncoming(msg: NetMessage): void {
    if (this.closed) {
      return;
    }
    for (const listener of this.messageListeners) {
      listener(msg);
    }
  }

  public deliverRemoteClose(): void {
    this.finalizeClose();
  }

  public send(msg: NetMessage): void {
    if (this.closed) {
      return;
    }
    const envelope: LocalEnvelope = {
      kind: 'LOCAL_DATA',
      joinCode: this.joinCode,
      from: this.localId,
      to: this.remoteId,
      payload: msg,
    };
    try {
      this.channel.postMessage(envelope);
    } catch {
      this.finalizeClose();
    }
  }

  public close(): void {
    if (this.closed) {
      return;
    }
    const envelope: LocalEnvelope = {
      kind: 'LOCAL_CLOSE',
      joinCode: this.joinCode,
      from: this.localId,
      to: this.remoteId,
    };
    try {
      this.channel.postMessage(envelope);
    } catch {
      // Ignore postMessage failure on closed channel
    }
    this.finalizeClose();
  }

  public onMessage(cb: (msg: NetMessage) => void): void {
    this.messageListeners.add(cb);
  }

  public onClose(cb: () => void): void {
    this.closeListeners.add(cb);
  }

  private finalizeClose(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    for (const listener of this.closeListeners) {
      listener();
    }
    this.messageListeners.clear();
    this.closeListeners.clear();
    this.onDestroySelf?.();
  }
}

export interface HostTransportOptions {
  readonly joinCode: string;
  readonly onConnection: (conn: NetConnection) => void;
  readonly onStatusChange?: (status: HostTransportStatus) => void;
}

/**
 * Accepts incoming client connections over BOTH PeerJS (WebRTC online across computers)
 * and BroadcastChannel (instant same-origin local multi-tab).
 */
export class HostServerTransport {
  private readonly joinCode: string;
  private readonly hostToken: string;
  private readonly onConnection: (conn: NetConnection) => void;
  private readonly onStatusChange?: (status: HostTransportStatus) => void;

  private localChannel: BroadcastChannel | null = null;
  private readonly localConnections = new Map<string, LocalBroadcastConnection>();
  private peer: Peer | null = null;
  private readonly peerConnections = new Set<PeerJsConnection>();

  private localReady = false;
  private onlineReady = false;
  private onlineError: string | null = null;
  private destroyed = false;

  constructor(options: HostTransportOptions) {
    this.joinCode = normalizeJoinCode(options.joinCode);
    this.hostToken = createUniqueToken('host');
    this.onConnection = options.onConnection;
    this.onStatusChange = options.onStatusChange;

    this.initLocalChannel();
    this.initPeerJs();
  }

  public getJoinCode(): string {
    return this.joinCode;
  }

  public getStatus(): HostTransportStatus {
    return {
      localReady: this.localReady,
      onlineReady: this.onlineReady,
      onlineError: this.onlineError,
    };
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    for (const conn of [...this.localConnections.values()]) {
      conn.close();
    }
    this.localConnections.clear();

    for (const conn of [...this.peerConnections]) {
      conn.close();
    }
    this.peerConnections.clear();

    if (this.localChannel) {
      this.localChannel.onmessage = null;
      this.localChannel.close();
      this.localChannel = null;
    }

    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // Ignore peer destroy error
      }
      this.peer = null;
    }
  }

  private emitStatus(): void {
    this.onStatusChange?.(this.getStatus());
  }

  private initLocalChannel(): void {
    const channel = createBroadcastChannelSafe(LOCAL_NET_CHANNEL_NAME);
    if (!channel) {
      this.localReady = false;
      this.emitStatus();
      return;
    }

    this.localChannel = channel;
    this.localReady = true;
    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (this.destroyed || !event.data || typeof event.data !== 'object') {
        return;
      }
      const env = event.data as LocalEnvelope;
      if (env.joinCode !== this.joinCode) {
        return;
      }

      if (env.kind === 'LOCAL_PING') {
        const pong: LocalEnvelope = {
          kind: 'LOCAL_PONG',
          joinCode: this.joinCode,
          hostToken: this.hostToken,
          clientId: env.clientId,
        };
        channel.postMessage(pong);
        return;
      }

      if (env.kind === 'LOCAL_CONNECT') {
        if (this.localConnections.has(env.clientId)) {
          return;
        }
        const conn = new LocalBroadcastConnection(
          env.clientId,
          channel,
          this.joinCode,
          this.hostToken,
          env.clientId,
          () => {
            this.localConnections.delete(env.clientId);
          },
        );
        this.localConnections.set(env.clientId, conn);
        const ack: LocalEnvelope = {
          kind: 'LOCAL_CONNECTED',
          joinCode: this.joinCode,
          hostToken: this.hostToken,
          clientId: env.clientId,
        };
        channel.postMessage(ack);
        this.onConnection(conn);
        return;
      }

      if (env.kind === 'LOCAL_DATA' && env.to === this.hostToken) {
        const conn = this.localConnections.get(env.from);
        conn?.deliverIncoming(env.payload);
        return;
      }

      if (env.kind === 'LOCAL_CLOSE' && env.to === this.hostToken) {
        const conn = this.localConnections.get(env.from);
        conn?.deliverRemoteClose();
      }
    };
    this.emitStatus();
  }

  private initPeerJs(): void {
    try {
      const peerId = codeToPeerId(this.joinCode);
      const peer = new Peer(peerId, PEER_OPTIONS);
      this.peer = peer;

      peer.on('open', () => {
        if (this.destroyed) {
          return;
        }
        this.onlineReady = true;
        this.onlineError = null;
        this.emitStatus();
      });

      peer.on('connection', (dataConn: DataConnection) => {
        if (this.destroyed) {
          dataConn.close();
          return;
        }
        const connId = createUniqueToken('peer');
        const onReady = (): void => {
          if (this.destroyed) {
            dataConn.close();
            return;
          }
          const wrapped = new PeerJsConnection(connId, dataConn);
          this.peerConnections.add(wrapped);
          wrapped.onClose(() => {
            this.peerConnections.delete(wrapped);
          });
          this.onConnection(wrapped);
        };

        if (dataConn.open) {
          onReady();
        } else {
          dataConn.once('open', onReady);
        }
      });

      peer.on('error', (err: { type?: string; message?: string }) => {
        if (this.destroyed) {
          return;
        }
        if (err.type === 'unavailable-id') {
          this.onlineReady = false;
          this.onlineError = 'Join code is already in use online — choose another code.';
        } else {
          this.onlineReady = false;
          this.onlineError =
            err.message || 'Online WebRTC signaling unavailable (local tabs still work).';
        }
        this.emitStatus();
      });

      peer.on('disconnected', () => {
        if (this.destroyed || peer.destroyed) {
          return;
        }
        this.onlineReady = false;
        this.emitStatus();
        // Attempt gentle reconnect to signaling server if network blipped
        window.setTimeout(() => {
          if (!this.destroyed && this.peer === peer && !peer.destroyed && peer.disconnected) {
            try {
              peer.reconnect();
            } catch {
              // Ignore reconnect failure
            }
          }
        }, 2500);
      });
    } catch {
      this.onlineReady = false;
      this.onlineError = 'WebRTC unavailable in this browser (local tabs still work).';
      this.emitStatus();
    }
  }
}

/**
 * Attempts to connect to a host via local BroadcastChannel first (fast, offline-capable
 * for same-origin tabs), then falls back to PeerJS WebRTC for cross-computer play.
 */
export async function connectToServerTransport(
  rawJoinCode: string,
  timeoutMs = 10000,
): Promise<NetConnection> {
  const joinCode = normalizeJoinCode(rawJoinCode);
  if (!joinCode) {
    throw new Error('Please enter a valid join code.');
  }

  // 1. Probe local BroadcastChannel first (180ms)
  const localConn = await tryConnectLocal(joinCode, 180);
  if (localConn) {
    return localConn;
  }

  // 2. Connect online via PeerJS WebRTC
  return connectPeerJs(joinCode, timeoutMs);
}

function tryConnectLocal(
  joinCode: string,
  probeTimeoutMs: number,
): Promise<NetConnection | null> {
  const channel = createBroadcastChannelSafe(LOCAL_NET_CHANNEL_NAME);
  if (!channel) {
    return Promise.resolve(null);
  }

  const clientId = createUniqueToken('localcli');

  return new Promise<NetConnection | null>((resolve) => {
    let settled = false;
    let conn: LocalBroadcastConnection | null = null;
    let hostToken: string | null = null;

    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        channel.onmessage = null;
        channel.close();
        resolve(null);
      }
    }, probeTimeoutMs);

    channel.onmessage = (event: MessageEvent<unknown>) => {
      if (!event.data || typeof event.data !== 'object') {
        return;
      }
      const env = event.data as LocalEnvelope;
      if (env.joinCode !== joinCode) {
        return;
      }

      if (!settled && env.kind === 'LOCAL_PONG' && env.clientId === clientId) {
        hostToken = env.hostToken;
        const connectEnv: LocalEnvelope = {
          kind: 'LOCAL_CONNECT',
          joinCode,
          clientId,
        };
        channel.postMessage(connectEnv);
        return;
      }

      if (!settled && env.kind === 'LOCAL_CONNECTED' && env.clientId === clientId) {
        settled = true;
        window.clearTimeout(timer);
        hostToken = env.hostToken;
        conn = new LocalBroadcastConnection(
          clientId,
          channel,
          joinCode,
          clientId,
          hostToken,
          () => {
            channel.onmessage = null;
            channel.close();
          },
        );
        resolve(conn);
        return;
      }

      if (conn && hostToken && env.kind === 'LOCAL_DATA' && env.to === clientId) {
        conn.deliverIncoming(env.payload);
        return;
      }

      if (conn && hostToken && env.kind === 'LOCAL_CLOSE' && env.to === clientId) {
        conn.deliverRemoteClose();
      }
    };

    const ping: LocalEnvelope = {
      kind: 'LOCAL_PING',
      joinCode,
      clientId,
    };
    channel.postMessage(ping);
  });
}

function connectPeerJs(joinCode: string, timeoutMs: number): Promise<NetConnection> {
  return new Promise<NetConnection>((resolve, reject) => {
    let settled = false;
    const targetPeerId = codeToPeerId(joinCode);
    const peer = new Peer(PEER_OPTIONS);
    let dataConn: DataConnection | null = null;

    const cleanupOnFail = (errMsg: string): void => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timer);
      try {
        dataConn?.close();
      } catch {
        // Ignore
      }
      try {
        peer.destroy();
      } catch {
        // Ignore
      }
      reject(new Error(errMsg));
    };

    const timer = window.setTimeout(() => {
      cleanupOnFail(`Timed out connecting to server "${joinCode}".`);
    }, timeoutMs);

    peer.on('open', () => {
      if (settled) {
        return;
      }
      dataConn = peer.connect(targetPeerId, { reliable: true });

      dataConn.on('open', () => {
        if (settled || !dataConn) {
          return;
        }
        settled = true;
        window.clearTimeout(timer);
        const wrapped = new PeerJsConnection(createUniqueToken('cli'), dataConn);
        wrapped.onClose(() => {
          try {
            peer.destroy();
          } catch {
            // Ignore
          }
        });
        resolve(wrapped);
      });

      dataConn.on('error', (err) => {
        cleanupOnFail(
          err instanceof Error
            ? err.message
            : `Failed to connect to server "${joinCode}".`,
        );
      });

      dataConn.on('close', () => {
        cleanupOnFail(`Server "${joinCode}" closed the connection.`);
      });
    });

    peer.on('error', (err: { type?: string; message?: string }) => {
      if (err.type === 'peer-unavailable') {
        cleanupOnFail(`No server found with code "${joinCode}".`);
      } else {
        cleanupOnFail(
          err.message || `Could not reach signaling server for "${joinCode}".`,
        );
      }
    });
  });
}
