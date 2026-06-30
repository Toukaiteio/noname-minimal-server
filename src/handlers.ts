import type { Client, EventItem, Room } from "./types.js";
import { state } from "./state.js";
import { util } from "./util.js";

function create(
  client: Client,
  key: string,
  nickname: string,
  avatar: string,
  config: unknown,
  mode: string
): void {
  if (client.onlineKey !== key) return;

  client.nickname = util.nickname(nickname);
  client.avatar = avatar;

  const room: Room = { key, owner: client };
  state.rooms.set(key, room);

  client.room = room;
  delete client.status;

  util.sendl(client, "createroom", key);
  util.updateRooms();
}

function enter(client: Client, key: string, nickname: string, avatar: string): void {
  const room = state.rooms.get(key);
  if (!room) return util.sendl(client, "enterroomfailed");

  client.nickname = util.nickname(nickname);
  client.avatar = avatar;
  client.room = room;
  delete client.status;

  if (!room.owner) return util.sendl(client, "enterroomfailed");

  if (
    !room.config ||
    (room.config.gameStarted && (!room.config.observe || !room.config.observeReady))
  ) {
    return util.sendl(client, "enterroomfailed");
  }

  client.owner = room.owner;
  util.sendl(room.owner, "onconnection", client.wsid);
  util.updateRooms();
}

function changeAvatar(client: Client, nickname: string, avatar: string): void {
  client.nickname = util.nickname(nickname);
  client.avatar = avatar;
  util.updateClients();
}

function handleKey(client: Client, id: unknown): void {
  if (!id || typeof id !== "object" || !Array.isArray(id)) {
    util.sendl(client, "denied", "key");
    return client.close();
  }
  if (state.banned.bannedKeys.has(String(id[0]))) {
    state.banned.bannedIps.add(client.clientIp);
    return client.close();
  }
  client.onlineKey = String(id[0]);
  if (client.keyCheck) clearTimeout(client.keyCheck);
}

function events(
  client: Client,
  cfg: EventItem | string,
  id: string,
  type: string
): void {
  if (
    state.banned.bannedKeys.has(id) ||
    typeof id !== "string" ||
    client.onlineKey !== id
  ) {
    state.banned.bannedIps.add(client.clientIp);
    client.close();
    return;
  }

  let changed = false;
  const now = Date.now();

  if (typeof cfg === "string") {
    for (const ev of state.events) {
      if (ev.id === cfg) {
        if (type === "join" && !ev.members.includes(id)) {
          ev.members.push(id);
          changed = true;
        }
        if (type === "leave") {
          const idx = ev.members.indexOf(id);
          if (idx !== -1) {
            ev.members.splice(idx, 1);
            if (ev.members.length === 0) {
              const index = state.events.indexOf(ev);
              if (index !== -1) state.events.splice(index, 1);
            }
            changed = true;
          }
        }
      }
    }
  } else if (
    cfg &&
    typeof cfg === "object" &&
    "utc" in cfg &&
    "day" in cfg &&
    "hour" in cfg &&
    "content" in cfg
  ) {
    if (state.events.length >= 20) util.sendl(client, "eventsdenied", "total");
    else if (cfg.utc <= now) util.sendl(client, "eventsdenied", "time");
    else if (util.isBanned(cfg.content)) util.sendl(client, "eventsdenied", "ban");
    else {
      const item: EventItem = {
        ...cfg,
        nickname: util.nickname(cfg.nickname),
        avatar: cfg.avatar || "caocao",
        creator: id,
        id: util.newId(),
        members: [id],
      };
      state.events.unshift(item);
      changed = true;
    }
  }

  if (changed) util.updateEvents();
}

function configHandler(client: Client, config: unknown): void {
  const room = client.room;
  if (!room || room.owner !== client) return;

  if (room.servermode) {
    room.servermode = false;
  }
  room.config = room.config ?? {};
  Object.assign(room.config, config);
  util.updateRooms();
}

function status(client: Client, str: unknown): void {
  if (typeof str === "string") client.status = str;
  else delete client.status;
  util.updateClients();
}

function send(client: Client, id: string, message: unknown): void {
  const target = state.clients.get(id);
  if (target && target.owner === client) {
    try {
      target.send(typeof message === "string" ? message : JSON.stringify(message));
    } catch {
      target.close();
    }
  }
}

function close(client: Client, id: string): void {
  const target = state.clients.get(id);
  if (target && target.owner === client) target.close();
}

type HandlerFn = (client: Client, ...args: unknown[]) => void;

export const handlers: Record<string, HandlerFn> = {
  create: create as HandlerFn,
  enter: enter as HandlerFn,
  changeAvatar: changeAvatar as HandlerFn,
  key: handleKey as HandlerFn,
  events: events as HandlerFn,
  config: configHandler as HandlerFn,
  status: status as HandlerFn,
  send: send as HandlerFn,
  close: close as HandlerFn,
};
