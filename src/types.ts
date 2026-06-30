import { WebSocket } from "ws";

export interface Client extends WebSocket {
  wsid: string;
  nickname: string;
  avatar: string;
  clientIp: string;
  onlineKey?: string;
  status?: string;
  owner?: Client;
  room?: Room;
  servermode?: boolean;
  beat?: boolean;
  keyCheck?: ReturnType<typeof setTimeout>;
  heartbeat?: ReturnType<typeof setInterval>;
}

export interface Room {
  key: string;
  owner?: Client;
  config?: {
    gameStarted?: boolean;
    observe?: boolean;
    observeReady?: boolean;
    [key: string]: unknown;
  };
  servermode?: boolean;
}

export interface EventItem {
  id: string;
  creator: string;
  nickname: string;
  avatar: string;
  utc: number;
  day: number;
  hour: number;
  content: string;
  members: string[];
}

export interface BannedState {
  bannedKeys: Set<string>;
  bannedIps: Set<string>;
  bannedKeyWords: string[];
}

export interface GlobalState {
  clients: Map<string, Client>;
  rooms: Map<string, Room>;
  events: EventItem[];
  banned: BannedState;
}
