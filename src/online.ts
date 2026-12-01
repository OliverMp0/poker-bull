import Peer, { type DataConnection } from "peerjs";
import type { Call, GameState } from "./game/types";

export type OnlineAction =
  | { type: "RAISE"; call: Call }
  | { type: "CHALLENGE" };

export type ClientMessage =
  | { type: "JOIN"; name: string }
  | { type: "ACTION"; action: OnlineAction };

export type ServerMessage =
  | { type: "LOBBY"; players: string[]; botCount: number }
  | { type: "START"; playerIndex: number; state: GameState }
  | { type: "STATE"; state: GameState; announcement?: string }
  | { type: "ERROR"; message: string };

const roomPeerId = (code: string) => `poker-bull-${code.trim().toLowerCase()}`;

const JOIN_TIMEOUT_MS = 15000;

// PeerJS's built-in TURN servers (*.turn.peerjs.com) no longer exist, so players on
// different networks need a relay configured at build time.
const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
  { urls: "stun:stun.cloudflare.com:3478" },
];

let iceServersPromise: Promise<RTCIceServer[]> | null = null;

// Metered TURN credentials endpoint; its API key is meant to be public in browser code.
const DEFAULT_ICE_SERVERS_URL = "https://olivermp0.metered.live/api/v1/turn/credentials?apiKey=afd145df37a28970c323da0b3ed3ecff3b2b";

function parseIceServers(value: unknown): RTCIceServer[] | null {
  const list = Array.isArray(value) ? value : (value as { iceServers?: unknown })?.iceServers;
  return Array.isArray(list) && list.length ? list as RTCIceServer[] : null;
}

/**
 * ICE servers come from (in order): VITE_ICE_SERVERS_URL (an endpoint returning a JSON
 * array of RTCIceServer, e.g. Metered's credentials API), VITE_ICE_SERVERS (inline JSON),
 * then free STUN servers only.
 */
export function loadIceServers(): Promise<RTCIceServer[]> {
  iceServersPromise ??= (async () => {
    const env = import.meta.env;
    const extra: RTCIceServer[] = [];
    const iceServersUrl = env.VITE_ICE_SERVERS_URL || DEFAULT_ICE_SERVERS_URL;
    if (iceServersUrl) {
      try {
        const response = await fetch(iceServersUrl);
        if (response.ok) extra.push(...(parseIceServers(await response.json()) ?? []));
      } catch (error) {
        console.warn("Could not load ICE servers", error);
      }
    }
    if (!extra.length && env.VITE_ICE_SERVERS) {
      try {
        extra.push(...(parseIceServers(JSON.parse(env.VITE_ICE_SERVERS)) ?? []));
      } catch (error) {
        console.warn("Invalid VITE_ICE_SERVERS", error);
      }
    }
    return [...DEFAULT_ICE_SERVERS, ...extra];
  })();
  return iceServersPromise;
}

export function hasRelayServer(servers: RTCIceServer[]): boolean {
  return servers.some(server => [server.urls].flat().some(url => /^turns?:/i.test(url)));
}

async function createPeer(id?: string): Promise<Peer> {
  const options = { config: { iceServers: await loadIceServers() }, debug: 1 };
  return id ? new Peer(id, options) : new Peer(options);
}

export class OnlineError extends Error {
  constructor(public kind: "room-unavailable" | "room-not-found" | "timeout" | "network", message: string) {
    super(message);
  }
}

function peerError(error: unknown): OnlineError {
  const type = (error as { type?: string })?.type;
  if (type === "unavailable-id") return new OnlineError("room-unavailable", "That room code is already in use.");
  if (type === "peer-unavailable") return new OnlineError("room-not-found", "No room with that code. Check the code and that the host is still waiting.");
  return new OnlineError("network", `Connection error${type ? ` (${type})` : ""}.`);
}

export class OnlineHost {
  private peer: Peer | null = null;
  private connections = new Map<string, DataConnection>();
  private closed = false;

  constructor(
    private code: string,
    private onMessage: (peerId: string, message: ClientMessage) => void,
    private onConnectionsChanged: () => void,
  ) {}

  async ready(): Promise<void> {
    const peer = await createPeer(roomPeerId(this.code));
    this.peer = peer;
    if (this.closed) peer.destroy();
    peer.on("connection", connection => {
      connection.on("open", () => {
        this.connections.set(connection.peer, connection);
        this.onConnectionsChanged();
      });
      connection.on("data", data => this.onMessage(connection.peer, data as ClientMessage));
      connection.on("close", () => {
        this.connections.delete(connection.peer);
        this.onConnectionsChanged();
      });
      connection.on("error", error => console.warn("Player connection error", error));
    });
    // Keep the room registered if the signaling socket drops mid-game.
    peer.on("disconnected", () => {
      if (!this.closed && !peer.destroyed) peer.reconnect();
    });
    await new Promise<void>((resolve, reject) => {
      if (peer.open) return resolve();
      peer.once("open", () => resolve());
      peer.once("error", error => reject(peerError(error)));
    });
  }

  peerIds(): string[] {
    return [...this.connections.keys()];
  }

  send(peerId: string, message: ServerMessage): void {
    this.connections.get(peerId)?.send(message);
  }

  broadcast(messageForPeer: (peerId: string) => ServerMessage): void {
    for (const [peerId, connection] of this.connections) connection.send(messageForPeer(peerId));
  }

  close(): void {
    this.closed = true;
    for (const connection of this.connections.values()) connection.close();
    this.peer?.destroy();
  }
}

export class OnlineClient {
  private peer: Peer | null = null;
  private connection: DataConnection | null = null;
  private closed = false;

  constructor(private onMessage: (message: ServerMessage) => void) {}

  async connect(code: string, name: string): Promise<void> {
    const peer = await createPeer();
    this.peer = peer;
    if (this.closed) peer.destroy();

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (error?: OnlineError) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (error) reject(error);
        else resolve();
      };
      const timer = window.setTimeout(() => finish(new OnlineError(
        "timeout",
        "Could not reach the host. Your networks probably block direct connections and need a TURN relay.",
      )), JOIN_TIMEOUT_MS);

      const connect = () => {
        const connection = peer.connect(roomPeerId(code), { reliable: true });
        this.connection = connection;
        connection.on("open", () => {
          connection.send({ type: "JOIN", name } satisfies ClientMessage);
          finish();
        });
        connection.on("data", data => this.onMessage(data as ServerMessage));
        connection.on("error", error => finish(peerError(error)));
        connection.on("iceStateChanged", state => {
          if (state === "failed") finish(new OnlineError(
            "network",
            "Direct connection to the host failed. A TURN relay is needed for your networks.",
          ));
        });
      };

      if (peer.open) connect();
      else peer.once("open", connect);
      peer.once("error", error => finish(peerError(error)));
    });
  }

  send(message: ClientMessage): void {
    this.connection?.send(message);
  }

  close(): void {
    this.closed = true;
    this.connection?.close();
    this.peer?.destroy();
  }
}
