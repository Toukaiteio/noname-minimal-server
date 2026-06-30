import type { Client, EventItem } from "./types.js";
import { state } from "./state.js";

function nickname(str: unknown): string {
  return typeof str === "string" ? str.slice(0, 12) : "无名玩家";
}

function isBanned(str: string): boolean {
  return state.banned.bannedKeyWords.some((k) => str.includes(k));
}

function sendl(client: Client, ...args: unknown[]): void {
  try {
    client.send(JSON.stringify(args));
  } catch {
    client.close();
  }
}

function newId(): string {
  return Math.floor(1e9 + Math.random() * 9e9).toString();
}

function buildRoomList(): unknown[] {
  const roomList: unknown[] = [];
  const clientCount = new Map<string, number>();

  state.rooms.forEach((_room, key) => clientCount.set(key, 0));

  state.clients.forEach((c) => {
    if (c.room && !c.servermode) {
      const key = c.room.key;
      clientCount.set(key, (clientCount.get(key) || 0) + 1);
    }
  });

  state.rooms.forEach((room, key) => {
    const count = clientCount.get(key) || 0;
    if (room.servermode) {
      roomList.push("server");
    } else if (room.owner && room.config) {
      if (count === 0) {
        sendl(room.owner, "reloadroom");
      }
      roomList.push([
        room.owner.nickname,
        room.owner.avatar,
        room.config,
        count,
        room.key,
      ]);
    }
  });

  return roomList;
}

function buildClientList(): unknown[] {
  const out: unknown[] = [];
  state.clients.forEach((c) => {
    out.push([c.nickname, c.avatar, !c.room, c.status, c.wsid, c.onlineKey]);
  });
  return out;
}

function updateRooms(): void {
  const roomList = buildRoomList();
  const clientList = buildClientList();
  state.clients.forEach((c) => {
    if (!c.room) sendl(c, "updaterooms", roomList, clientList);
  });
}

function updateClients(): void {
  const list = buildClientList();
  state.clients.forEach((c) => {
    if (!c.room) sendl(c, "updateclients", list);
  });
}

function checkEvents(): EventItem[] {
  const now = Date.now();
  for (let i = 0; i < state.events.length; i++) {
    if (state.events[i].utc <= now) {
      state.events.splice(i--, 1);
    }
  }
  return state.events;
}

function updateEvents(): void {
  checkEvents();
  state.clients.forEach((c) => {
    if (!c.room) sendl(c, "updateevents", state.events);
  });
}

export const util = {
  nickname,
  isBanned,
  sendl,
  newId,
  buildRoomList,
  buildClientList,
  updateRooms,
  updateClients,
  checkEvents,
  updateEvents,
};
