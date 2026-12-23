import { MqttWssClient } from './MqttWssClient';
import { normalizeJoinCode, type ServerListing } from './protocol';

const LOCAL_LOBBY_CHANNEL = 'flowerio-lobby-v1';
const LOCAL_SERVERS_STORAGE_KEY = 'flowerio_local_servers_v1';
const RECENT_SERVERS_STORAGE_KEY = 'flowerio_recent_servers_v1';
const MAX_RECENT_SERVERS = 8;
const LOCAL_SERVER_TTL_MS = 7000;
const ONLINE_SERVER_TTL_MS = 16000;
const ANNOUNCE_INTERVAL_MS = 2500;
const MQTT_TOPIC_PREFIX = 'flowerio/v1/servers/';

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

export type ServerDirectoryListener = () => void;

/**
 * Maintains a live merged list of discoverable servers:
 * 1. Local same-origin servers (BroadcastChannel + localStorage) — instant & offline-capable
 * 2. Online public servers (MQTT-over-WSS heartbeats) — cross-computer discovery
 * 3. Recent servers joined by this player (persisted in localStorage)
 */
export class ServerDirectory {
  private readonly listeners = new Set<ServerDirectoryListener>();
  private readonly localServers = new Map<string, ServerListing>();
  private readonly onlineServers = new Map<string, ServerListing>();
  private recentServers: ServerListing[] = [];

  private localChannel: BroadcastChannel | null = null;
  private publicBroker: MqttWssClient | null = null;
  private hostedRecordProvider: (() => PublishedServerRecord | null) | null =
    null;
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

    for (const [code, entry] of this.onlineServers) {
      merged.set(code, entry);
    }
    for (const [code, entry] of this.localServers) {
      merged.set(code, entry);
    }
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

    try {
      const msg: LobbyChannelMessage = { type: 'ANNOUNCE', listing: freshRecord };
      this.localChannel?.postMessage(msg);
    } catch {
      // Ignore
    }
    this.upsertLocalStorageRecord(freshRecord);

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
      ch.postMessage({ type: 'DISCOVER' } satisfies LobbyChannelMessage);
    } catch {
      this.localChannel = null;
    }
  }

  private initPublicBroker(): void {
    this.publicBroker = new MqttWssClient({
      onMessage: (topic, payload) => {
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
          // Ignore malformed messages
        }
      },
      onReady: () => {
        if (this.hostedPublicFlag) {
          this.broadcastHostedOnce();
        }
      },
    });
    this.publicBroker.subscribe(`${MQTT_TOPIC_PREFIX}+`);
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
        if (
          rec &&
          typeof rec.updatedAt === 'number' &&
          now - rec.updatedAt <= LOCAL_SERVER_TTL_MS
        ) {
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
