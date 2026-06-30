import { WebSocketServer, type WebSocket } from "ws";
import type { Client } from "./types.js";
import { state } from "./state.js";
import { util } from "./util.js";
import { handlers } from "./handlers.js";

export function createServer(port: number): WebSocketServer {
  const wss = new WebSocketServer({ port });

  wss.on("connection", (ws: WebSocket, req) => {
    const client = ws as Client;
    const ip = req.socket.remoteAddress ?? "";

    if (state.banned.bannedIps.has(ip)) {
      util.sendl(client, "denied", "banned");
      return setTimeout(() => ws.close(), 500);
    }

    client.wsid = util.newId();
    client.clientIp = ip;
    state.clients.set(client.wsid, client);

    client.keyCheck = setTimeout(() => {
      util.sendl(client, "denied", "key");
      setTimeout(() => client.close(), 500);
    }, 2000);

    util.sendl(
      client,
      "roomlist",
      util.buildRoomList(),
      util.checkEvents(),
      util.buildClientList(),
      client.wsid
    );

    client.heartbeat = setInterval(() => {
      if (client.beat) {
        client.close();
        if (client.heartbeat) clearInterval(client.heartbeat);
        return;
      }
      client.beat = true;
      try {
        client.send("heartbeat");
      } catch {
        client.close();
      }
    }, 60_000);

    client.on("message", (msg: WebSocket.RawData) => {
      const raw = msg.toString();
      if (raw === "heartbeat") {
        client.beat = false;
        return;
      }

      if (client.owner) {
        util.sendl(client.owner, "onmessage", client.wsid, raw);
        return;
      }

      let arr: unknown[];
      try {
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) throw new Error();
        arr = parsed;
      } catch {
        util.sendl(client, "denied", "banned");
        return;
      }

      if (arr.shift() !== "server") return;

      const type = arr.shift();
      if (typeof type !== "string") return;

      const handler = handlers[type];
      if (!handler) return;

      handler(client, ...arr);
    });

    client.on("close", () => {
      state.rooms.forEach((room, key) => {
        if (room.owner === client) {
          state.clients.forEach((c) => {
            if (c.room === room && c !== client) {
              util.sendl(c, "selfclose");
            }
          });
          state.rooms.delete(key);
        }
      });

      if (client.owner) util.sendl(client.owner, "onclose", client.wsid);

      state.clients.delete(client.wsid);

      if (client.room) util.updateRooms();
      else util.updateClients();
    });
  });

  return wss;
}

if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
  const PORT = parseInt(process.env.PORT || "8082", 10);
  createServer(PORT);
  console.log(`Noname room server listening on port ${PORT}`);
}
