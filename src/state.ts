import type { Client, GlobalState } from "./types.js";

export const state: GlobalState = {
  clients: new Map<string, Client>(),
  rooms: new Map(),
  events: [],
  banned: {
    bannedKeys: new Set(),
    bannedIps: new Set(),
    bannedKeyWords: [],
  },
};
