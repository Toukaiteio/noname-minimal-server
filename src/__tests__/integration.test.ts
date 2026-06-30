import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { WebSocket } from "ws";
import type { Client } from "../types.js";
import { state } from "../state.js";
import { createServer } from "../index.js";

function resetState() {
  state.clients.clear();
  state.rooms.clear();
  state.events.length = 0;
  state.banned.bannedIps.clear();
  state.banned.bannedKeys.clear();
  state.banned.bannedKeyWords.length = 0;
}

let serverPort = 19000;
let currentServer: ReturnType<typeof createServer> | null = null;

async function startServer(): Promise<number> {
  const port = serverPort++;
  return new Promise((resolve, reject) => {
    try {
      currentServer = createServer(port);
      currentServer.on("listening", () => resolve(port));
      currentServer.on("error", reject);
    } catch (e) {
      reject(e);
    }
  });
}

async function stopServer(): Promise<void> {
  if (currentServer) {
    // Close all existing clients first
    const clientsToClose: Client[] = [];
    state.clients.forEach((c) => clientsToClose.push(c));

    for (const c of clientsToClose) {
      try {
        c.terminate();
      } catch {
        // ignore
      }
    }

    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => resolve(), 2000);
      currentServer!.close(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    currentServer = null;
  }
}

interface TestClient {
  ws: WebSocket;
  messages: unknown[];
  send: (data: unknown) => void;
  close: () => Promise<void>;
  getMessages: () => unknown[];
  waitFor: (predicate: (msg: unknown) => boolean, timeout?: number) => Promise<unknown>;
  getRawMessages: () => unknown[];
}

function connectClient(port: number): Promise<TestClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const messages: unknown[] = [];
    const rawMessages: unknown[] = [];

    const timeout = setTimeout(() => {
      ws.close();
      reject(new Error("Connection timeout"));
    }, 5000);

    ws.on("open", () => {
      const client: TestClient = {
        ws,
        messages,
        send: (data: unknown) => {
          ws.send(typeof data === "string" ? data : JSON.stringify(data));
        },
        close: () =>
          new Promise<void>((res) => {
            if (ws.readyState === WebSocket.CLOSED) return res();
            ws.close();
            ws.once("close", () => res());
            setTimeout(res, 1000);
          }),
        getMessages: () => messages,
        getRawMessages: () => rawMessages,
        waitFor: (predicate: (msg: unknown) => boolean, waitTimeout = 5000) =>
          new Promise((res, rej) => {
            const existing = messages.find(predicate);
            if (existing) return res(existing);

            const timer = setTimeout(() => {
              ws.removeListener("message", handler);
              rej(new Error("Timeout waiting for message"));
            }, waitTimeout);

            const handler = () => {
              const msg = messages[messages.length - 1];
              if (predicate(msg)) {
                ws.removeListener("message", handler);
                clearTimeout(timer);
                res(msg);
              }
            };

            ws.on("message", handler);
          }),
      };
      clearTimeout(timeout);
      resolve(client);
    });

    ws.on("message", (data) => {
      const raw = data.toString();
      rawMessages.push(raw);
      try {
        messages.push(JSON.parse(raw));
      } catch {
        messages.push(raw);
      }
    });

    ws.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

beforeEach(() => {
  resetState();
});

afterEach(async () => {
  await stopServer();
  resetState();
});

describe("WebSocket Server - Connection", () => {
  it("should send roomlist on connect with wsid", async () => {
    const port = await startServer();
    const client = await connectClient(port);

    const first = client.getMessages()[0] as unknown[];
    expect(first[0]).toBe("roomlist");
    expect(first[1]).toEqual([]); // room list (empty)
    expect(first[2]).toEqual([]); // events (empty)
    expect(Array.isArray(first[3])).toBe(true); // client list
    expect(typeof first[4]).toBe("string"); // wsid
    expect((first[4] as string).length).toBe(10);

    await client.close();
  });

  it("should deny banned IP", async () => {
    const port = await startServer();

    // We need to ban the IP before connecting. The server sees IPv6 loopback ::1
    // when connecting to 127.0.0.1 on most systems
    state.banned.bannedIps.add("::1");
    state.banned.bannedIps.add("127.0.0.1");
    state.banned.bannedIps.add("::ffff:127.0.0.1");

    const client = await connectClient(port);

    const msg = await client.waitFor(
      (m) => (m as unknown[])[0] === "denied" && (m as unknown[])[1] === "banned",
      3000
    );
    expect(msg).toEqual(["denied", "banned"]);

    await client.close();
  });
});

describe("WebSocket Server - Key validation", () => {
  it("should deny key if not sent within timeout", async () => {
    const port = await startServer();
    const client = await connectClient(port);

    // Wait for roomlist
    await client.waitFor((m) => (m as unknown[])[0] === "roomlist");

    // Wait for key denial (keyCheck timeout is 2000ms)
    const denied = await client.waitFor(
      (m) => (m as unknown[])[0] === "denied" && (m as unknown[])[1] === "key",
      5000
    );
    expect(denied).toEqual(["denied", "key"]);

    await client.close();
  });

  it("should accept valid key and cancel timeout", async () => {
    const port = await startServer();
    const client = await connectClient(port);

    const roomlist = await client.waitFor((m) => (m as unknown[])[0] === "roomlist");

    // Send valid key
    client.send(["server", "key", ["myValidKey123"]]);

    // Wait past the 2000ms timeout
    await new Promise((r) => setTimeout(r, 2800));

    // Should NOT have received any denial
    const deniedMsgs = client
      .getMessages()
      .filter((m) => Array.isArray(m) && (m as unknown[])[0] === "denied");
    expect(deniedMsgs).toHaveLength(0);

    await client.close();
  });

  it("should reject invalid key format (string)", async () => {
    const port = await startServer();
    const client = await connectClient(port);

    await client.waitFor((m) => (m as unknown[])[0] === "roomlist");

    // Send invalid key (string instead of array)
    client.send(["server", "key", "invalidKeyFormat"]);

    const denied = await client.waitFor(
      (m) => (m as unknown[])[0] === "denied" && (m as unknown[])[1] === "key",
      3000
    );
    expect(denied).toEqual(["denied", "key"]);

    await client.close();
  });

  it("should reject null key", async () => {
    const port = await startServer();
    const client = await connectClient(port);

    await client.waitFor((m) => (m as unknown[])[0] === "roomlist");

    client.send(["server", "key", null]);

    const denied = await client.waitFor(
      (m) => (m as unknown[])[0] === "denied" && (m as unknown[])[1] === "key",
      3000
    );
    expect(denied).toEqual(["denied", "key"]);

    await client.close();
  });
});

describe("WebSocket Server - Message parsing", () => {
  it("should deny on non-JSON message", async () => {
    const port = await startServer();
    const client = await connectClient(port);

    await client.waitFor((m) => (m as unknown[])[0] === "roomlist");

    // Send raw non-JSON
    client.ws.send("not json at all");

    const denied = await client.waitFor(
      (m) => (m as unknown[])[0] === "denied" && (m as unknown[])[1] === "banned",
      3000
    );
    expect(denied).toEqual(["denied", "banned"]);

    await client.close();
  });

  it("should deny on non-array JSON", async () => {
    const port = await startServer();
    const client = await connectClient(port);

    await client.waitFor((m) => (m as unknown[])[0] === "roomlist");

    client.ws.send('{"not": "array"}');

    const denied = await client.waitFor(
      (m) => (m as unknown[])[0] === "denied" && (m as unknown[])[1] === "banned",
      3000
    );
    expect(denied).toEqual(["denied", "banned"]);

    await client.close();
  });

  it("should ignore messages not starting with 'server'", async () => {
    const port = await startServer();
    const client = await connectClient(port);

    await client.waitFor((m) => (m as unknown[])[0] === "roomlist");

    client.send(["client", "something"]);
    await new Promise((r) => setTimeout(r, 500));

    // Only roomlist should be present (no additional messages)
    const nonHeartbeat = client.getMessages().filter(
      (m) => typeof m !== "string"
    );
    expect(nonHeartbeat).toHaveLength(1);

    await client.close();
  });

  it("should not respond to unknown handler types", async () => {
    const port = await startServer();
    const client = await connectClient(port);

    await client.waitFor((m) => (m as unknown[])[0] === "roomlist");

    client.send(["server", "nonexistentHandler"]);
    await new Promise((r) => setTimeout(r, 500));

    // Filter to only roomlist and denied messages - no response for unknown handler
    const responses = client.getMessages().filter(
      (m) => typeof m !== "string" && (m as unknown[])[0] !== "updaterooms" && (m as unknown[])[0] !== "updateclients"
    );
    // Should only have roomlist (no denied, no error for unknown handler)
    expect(responses).toHaveLength(1);
    expect((responses[0] as unknown[])[0]).toBe("roomlist");

    await client.close();
  });
});

describe("WebSocket Server - Room lifecycle", () => {
  it("should create room and notify other clients after config", async () => {
    const port = await startServer();

    // First client (lobby observer)
    const observer = await connectClient(port);
    await observer.waitFor((m) => (m as unknown[])[0] === "roomlist");

    // Second client (will create room)
    const creator = await connectClient(port);
    await creator.waitFor((m) => (m as unknown[])[0] === "roomlist");

    // Send key
    creator.send(["server", "key", ["creatorKey1"]]);
    await new Promise((r) => setTimeout(r, 200));

    // Create room then set config
    creator.send(["server", "create", "creatorKey1", "roomOwner", "caocao", {}, "normal"]);
    await creator.waitFor((m) => (m as unknown[])[0] === "createroom", 3000);

    // Set config so the room becomes visible in room list
    creator.send(["server", "config", { gameStarted: false }]);

    // Observer should receive updaterooms with the room visible
    // (may receive multiple updaterooms - we need the one with the room in it)
    const updated = await observer.waitFor(
      (m) => (m as unknown[])[0] === "updaterooms" && ((m as unknown[])[1] as unknown[]).length === 1,
      5000
    );
    expect((updated as unknown[])[1]).toHaveLength(1); // one room in list

    await creator.close();
    await observer.close();
  });

  it("should handle owner disconnect and notify room members", async () => {
    const port = await startServer();

    const owner = await connectClient(port);
    await owner.waitFor((m) => (m as unknown[])[0] === "roomlist");
    owner.send(["server", "key", ["ownerKey123"]]);
    await new Promise((r) => setTimeout(r, 300));

    // Create room then set config
    owner.send(["server", "create", "ownerKey123", "owner", "caocao", {}, "normal"]);
    await owner.waitFor((m) => (m as unknown[])[0] === "createroom", 3000);
    owner.send(["server", "config", { gameStarted: false }]);
    await new Promise((r) => setTimeout(r, 300));

    // Guest enters
    const guest = await connectClient(port);
    await guest.waitFor((m) => (m as unknown[])[0] === "roomlist");
    guest.send(["server", "key", ["guestKey123"]]);
    await new Promise((r) => setTimeout(r, 300));
    guest.send(["server", "enter", "ownerKey123", "guest", "caocao"]);

    // Owner should receive onconnection when guest enters
    await owner.waitFor((m) => (m as unknown[])[0] === "onconnection", 5000);

    // Owner disconnects
    await owner.close();
    await new Promise((r) => setTimeout(r, 1500));

    // Guest should receive selfclose
    const selfclose = await guest.waitFor((m) => (m as unknown[])[0] === "selfclose", 5000);
    expect(selfclose).toBeDefined();

    await new Promise((r) => setTimeout(r, 500));
    await guest.close();
  });

  it("should notify owner when guest disconnects from room", async () => {
    const port = await startServer();

    const owner = await connectClient(port);
    await owner.waitFor((m) => (m as unknown[])[0] === "roomlist");
    owner.send(["server", "key", ["ownerKey999"]]);
    await new Promise((r) => setTimeout(r, 200));
    owner.send(["server", "create", "ownerKey999", "owner", "caocao", {}, "normal"]);
    await owner.waitFor((m) => (m as unknown[])[0] === "createroom", 3000);
    owner.send(["server", "config", { gameStarted: false }]);
    await new Promise((r) => setTimeout(r, 200));

    const guest = await connectClient(port);
    await guest.waitFor((m) => (m as unknown[])[0] === "roomlist");
    guest.send(["server", "key", ["guestKey999"]]);
    await new Promise((r) => setTimeout(r, 200));
    guest.send(["server", "enter", "ownerKey999", "guest", "caocao"]);

    // Owner should receive onconnection
    await owner.waitFor((m) => (m as unknown[])[0] === "onconnection", 3000);

    // Guest closes
    await guest.close();
    await new Promise((r) => setTimeout(r, 500));

    // Owner should receive onclose
    const onclose = await owner.waitFor((m) => (m as unknown[])[0] === "onclose", 5000);
    expect(onclose).toBeDefined();

    await owner.close();
  });
});

describe("WebSocket Server - Client relay messages", () => {
  it("should relay messages from guest to owner", async () => {
    const port = await startServer();

    const owner = await connectClient(port);
    await owner.waitFor((m) => (m as unknown[])[0] === "roomlist");
    owner.send(["server", "key", ["relayKey01"]]);
    await new Promise((r) => setTimeout(r, 200));
    owner.send(["server", "create", "relayKey01", "owner", "caocao", {}, "normal"]);
    await owner.waitFor((m) => (m as unknown[])[0] === "createroom", 3000);
    owner.send(["server", "config", { gameStarted: false }]);
    await new Promise((r) => setTimeout(r, 200));

    const guest = await connectClient(port);
    await guest.waitFor((m) => (m as unknown[])[0] === "roomlist");
    guest.send(["server", "key", ["relayKey02"]]);
    await new Promise((r) => setTimeout(r, 200));
    guest.send(["server", "enter", "relayKey01", "guest", "caocao"]);

    const connMsg = await owner.waitFor((m) => (m as unknown[])[0] === "onconnection", 3000);
    const guestWsid = (connMsg as unknown[])[1] as string;

    // Guest sends a game message
    const gameMessage = JSON.stringify(["game", "move", "attack"]);
    guest.ws.send(gameMessage);

    // Owner should receive onmessage with guest's wsid and the raw message
    const relayed = await owner.waitFor(
      (m) => (m as unknown[])[0] === "onmessage" && (m as unknown[])[1] === guestWsid,
      3000
    );
    expect(relayed[2]).toBe(gameMessage);

    await guest.close();
    await owner.close();
  });
});

describe("WebSocket Server - Heartbeat", () => {
  it("should accept heartbeat response from client", async () => {
    const port = await startServer();
    const client = await connectClient(port);

    await client.waitFor((m) => (m as unknown[])[0] === "roomlist");

    // Send heartbeat response (raw string, not JSON)
    client.ws.send("heartbeat");

    // Connection should stay alive - verify by sending another message
    await new Promise((r) => setTimeout(r, 300));
    client.send(["server", "key", ["hbTestKey"]]);
    await new Promise((r) => setTimeout(r, 200));

    // No denial should have been sent
    const denied = client.getMessages().filter(
      (m) => Array.isArray(m) && (m as unknown[])[0] === "denied"
    );
    expect(denied).toHaveLength(0);

    await client.close();
  });
});
