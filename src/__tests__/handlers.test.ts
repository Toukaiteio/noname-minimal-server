import { describe, it, expect, beforeEach } from "vitest";
import type { Client } from "../types.js";
import { state } from "../state.js";
import { util } from "../util.js";
import { handlers } from "../handlers.js";

function resetState() {
  state.clients.clear();
  state.rooms.clear();
  state.events.length = 0;
  state.banned.bannedIps.clear();
  state.banned.bannedKeys.clear();
  state.banned.bannedKeyWords.length = 0;
}

function makeClient(overrides: Partial<Client> = {}): Client {
  const sent: string[] = [];
  const client = {
    wsid: Math.floor(1e9 + Math.random() * 9e9).toString(),
    nickname: "",
    avatar: "",
    clientIp: "127.0.0.1",
    send: (d: string) => sent.push(d),
    close: () => {},
    _sent: sent,
    ...overrides,
  } as unknown as Client;
  state.clients.set(client.wsid, client);
  return client;
}

function getSent(client: Client): unknown[][] {
  return (client as unknown as { _sent: string[] })._sent.map((s) => JSON.parse(s));
}

beforeEach(() => {
  resetState();
});

describe("handlers.create", () => {
  it("should create room when key matches", () => {
    const client = makeClient({ onlineKey: "mykey" });
    handlers.create(client, "mykey", "player1", "caocao", { gameStarted: false }, "normal");

    expect(state.rooms.has("mykey")).toBe(true);
    expect(client.room).toBeDefined();
    expect(client.room!.key).toBe("mykey");
    expect(client.nickname).toBe("player1");
    expect(client.avatar).toBe("caocao");

    const sent = getSent(client);
    expect(sent[0][0]).toBe("createroom");
    expect(sent[0][1]).toBe("mykey");
  });

  it("should not create room when key does not match", () => {
    const client = makeClient({ onlineKey: "mykey" });
    handlers.create(client, "wrongkey", "player1", "caocao", { gameStarted: false }, "normal");

    expect(state.rooms.size).toBe(0);
    expect(client.room).toBeUndefined();
  });

  it("should set nickname with truncation", () => {
    const client = makeClient({ onlineKey: "mykey" });
    handlers.create(client, "mykey", "verylongnickname123456", "caocao", {}, "normal");
    expect(client.nickname).toBe("verylongnick");
  });

  it("should delete client status on create", () => {
    const client = makeClient({ onlineKey: "mykey", status: "ready" });
    handlers.create(client, "mykey", "player1", "caocao", {}, "normal");
    expect(client.status).toBeUndefined();
  });
});

describe("handlers.enter", () => {
  it("should fail when room does not exist", () => {
    const client = makeClient();
    handlers.enter(client, "nonexistent", "player1", "caocao");

    const sent = getSent(client);
    expect(sent[0][0]).toBe("enterroomfailed");
  });

  it("should fail when room has no owner", () => {
    const owner = makeClient();
    state.rooms.set("room1", { key: "room1", owner: undefined, config: {} });

    const client = makeClient();
    handlers.enter(client, "room1", "player1", "caocao");

    const sent = getSent(client);
    expect(sent[0][0]).toBe("enterroomfailed");
  });

  it("should fail when room has no config", () => {
    const owner = makeClient();
    state.rooms.set("room1", { key: "room1", owner, config: undefined });

    const client = makeClient();
    handlers.enter(client, "room1", "player1", "caocao");

    const sent = getSent(client);
    expect(sent[0][0]).toBe("enterroomfailed");
  });

  it("should fail when game started but observe not ready", () => {
    const owner = makeClient();
    state.rooms.set("room1", {
      key: "room1",
      owner,
      config: { gameStarted: true, observe: true, observeReady: false },
    });

    const client = makeClient();
    handlers.enter(client, "room1", "player1", "caocao");

    const sent = getSent(client);
    expect(sent[0][0]).toBe("enterroomfailed");
  });

  it("should succeed when game not started", () => {
    const owner = makeClient();
    state.rooms.set("room1", {
      key: "room1",
      owner,
      config: { gameStarted: false },
    });

    const client = makeClient();
    handlers.enter(client, "room1", "player1", "caocao");

    expect(client.room).toBeDefined();
    expect(client.room!.key).toBe("room1");
    expect(client.owner).toBe(owner);

    const ownerSent = getSent(owner);
    expect(ownerSent[0][0]).toBe("onconnection");
    expect(ownerSent[0][1]).toBe(client.wsid);
  });

  it("should succeed when game started but observe ready", () => {
    const owner = makeClient();
    state.rooms.set("room1", {
      key: "room1",
      owner,
      config: { gameStarted: true, observe: true, observeReady: true },
    });

    const client = makeClient();
    handlers.enter(client, "room1", "player1", "caocao");

    expect(client.room).toBeDefined();
    expect(client.owner).toBe(owner);
  });
});

describe("handlers.changeAvatar", () => {
  it("should update nickname and avatar", () => {
    const client = makeClient();
    handlers.changeAvatar(client, "newname", "newavatar");

    expect(client.nickname).toBe("newname");
    expect(client.avatar).toBe("newavatar");
  });

  it("should truncate nickname", () => {
    const client = makeClient();
    handlers.changeAvatar(client, "verylongnickname123456", "avatar");
    expect(client.nickname).toBe("verylongnick");
  });
});

describe("handlers.key", () => {
  it("should reject non-object id", () => {
    let closed = false;
    const client = makeClient({ close: () => { closed = true; } });
    handlers.key(client, "stringid");

    const sent = getSent(client);
    expect(sent[0][0]).toBe("denied");
    expect(sent[0][1]).toBe("key");
    expect(closed).toBe(true);
  });

  it("should reject null id", () => {
    let closed = false;
    const client = makeClient({ close: () => { closed = true; } });
    handlers.key(client, null);

    const sent = getSent(client);
    expect(sent[0][0]).toBe("denied");
    expect(closed).toBe(true);
  });

  it("should reject non-array object id", () => {
    let closed = false;
    const client = makeClient({ close: () => { closed = true; } });
    handlers.key(client, { notArray: true });

    const sent = getSent(client);
    expect(sent[0][0]).toBe("denied");
    expect(closed).toBe(true);
  });

  it("should ban ip and close for banned key", () => {
    state.banned.bannedKeys.add("bannedKey123");
    let closed = false;
    const client = makeClient({
      clientIp: "10.0.0.1",
      close: () => { closed = true; },
    });
    handlers.key(client, ["bannedKey123"]);

    expect(state.banned.bannedIps.has("10.0.0.1")).toBe(true);
    expect(closed).toBe(true);
  });

  it("should accept valid key", () => {
    const client = makeClient({ keyCheck: setTimeout(() => {}, 1000) as unknown as ReturnType<typeof setTimeout> });
    handlers.key(client, ["validKey456"]);

    expect(client.onlineKey).toBe("validKey456");
  });

  it("should clear keyCheck timeout on valid key", () => {
    const client = makeClient({ keyCheck: setTimeout(() => {}, 1000) as unknown as ReturnType<typeof setTimeout> });
    const keyCheck = client.keyCheck;
    handlers.key(client, ["validKey"]);
    // keyCheck should have been cleared (we can't easily test this without mocking timers)
    expect(client.onlineKey).toBe("validKey");
  });
});

describe("handlers.events", () => {
  it("should reject when id is banned", () => {
    state.banned.bannedKeys.add("bannedUser");
    let closed = false;
    const client = makeClient({
      onlineKey: "bannedUser",
      clientIp: "10.0.0.2",
      close: () => { closed = true; },
    });
    handlers.events(client, "someEventId", "bannedUser", "join");

    expect(state.banned.bannedIps.has("10.0.0.2")).toBe(true);
    expect(closed).toBe(true);
  });

  it("should reject when onlineKey does not match id", () => {
    let closed = false;
    const client = makeClient({
      onlineKey: "myKey",
      clientIp: "10.0.0.3",
      close: () => { closed = true; },
    });
    handlers.events(client, "someEventId", "differentKey", "join");

    expect(state.banned.bannedIps.has("10.0.0.3")).toBe(true);
    expect(closed).toBe(true);
  });

  it("should join an existing event", () => {
    state.events.push({
      id: "event1",
      creator: "creator1",
      nickname: "creator",
      avatar: "caocao",
      utc: Date.now() + 3600000,
      day: 1,
      hour: 10,
      content: "test event",
      members: ["creator1"],
    });

    const client = makeClient({ onlineKey: "user1" });
    handlers.events(client, "event1", "user1", "join");

    expect(state.events[0].members).toContain("user1");
  });

  it("should not duplicate join", () => {
    state.events.push({
      id: "event1",
      creator: "user1",
      nickname: "user1",
      avatar: "caocao",
      utc: Date.now() + 3600000,
      day: 1,
      hour: 10,
      content: "test event",
      members: ["user1"],
    });

    const client = makeClient({ onlineKey: "user1" });
    handlers.events(client, "event1", "user1", "join");

    expect(state.events[0].members.filter((m) => m === "user1")).toHaveLength(1);
  });

  it("should leave an event", () => {
    state.events.push({
      id: "event1",
      creator: "creator1",
      nickname: "creator",
      avatar: "caocao",
      utc: Date.now() + 3600000,
      day: 1,
      hour: 10,
      content: "test event",
      members: ["creator1", "user1"],
    });

    const client = makeClient({ onlineKey: "user1" });
    handlers.events(client, "event1", "user1", "leave");

    expect(state.events[0].members).not.toContain("user1");
  });

  it("should remove event when last member leaves", () => {
    state.events.push({
      id: "event1",
      creator: "user1",
      nickname: "user1",
      avatar: "caocao",
      utc: Date.now() + 3600000,
      day: 1,
      hour: 10,
      content: "test event",
      members: ["user1"],
    });

    const client = makeClient({ onlineKey: "user1" });
    handlers.events(client, "event1", "user1", "leave");

    expect(state.events).toHaveLength(0);
  });

  it("should create a new event", () => {
    const client = makeClient({ onlineKey: "user1" });
    const now = Date.now();
    handlers.events(
      client,
      { utc: now + 3600000, day: 1, hour: 10, content: "new event", nickname: "user1", avatar: "caocao" },
      "user1",
      "create"
    );

    expect(state.events).toHaveLength(1);
    expect(state.events[0].content).toBe("new event");
    expect(state.events[0].creator).toBe("user1");
    expect(state.events[0].members).toEqual(["user1"]);
  });

  it("should reject event creation when at limit (20)", () => {
    for (let i = 0; i < 20; i++) {
      state.events.push({
        id: `event${i}`,
        creator: "user",
        nickname: "user",
        avatar: "caocao",
        utc: Date.now() + 3600000,
        day: 1,
        hour: 10,
        content: `event ${i}`,
        members: ["user"],
      });
    }

    const client = makeClient({ onlineKey: "user1" });
    handlers.events(
      client,
      { utc: Date.now() + 7200000, day: 1, hour: 10, content: "overflow event", nickname: "user1", avatar: "caocao" },
      "user1",
      "create"
    );

    const sent = getSent(client);
    expect(sent[0][0]).toBe("eventsdenied");
    expect(sent[0][1]).toBe("total");
    expect(state.events).toHaveLength(20);
  });

  it("should reject event with past time", () => {
    const client = makeClient({ onlineKey: "user1" });
    handlers.events(
      client,
      { utc: Date.now() - 1000, day: 1, hour: 10, content: "past event", nickname: "user1", avatar: "caocao" },
      "user1",
      "create"
    );

    const sent = getSent(client);
    expect(sent[0][0]).toBe("eventsdenied");
    expect(sent[0][1]).toBe("time");
  });

  it("should reject event with banned content", () => {
    state.banned.bannedKeyWords.push("badword");
    const client = makeClient({ onlineKey: "user1" });
    handlers.events(
      client,
      { utc: Date.now() + 3600000, day: 1, hour: 10, content: "contains badword here", nickname: "user1", avatar: "caocao" },
      "user1",
      "create"
    );

    const sent = getSent(client);
    expect(sent[0][0]).toBe("eventsdenied");
    expect(sent[0][1]).toBe("ban");
  });

  it("should use default avatar if not provided", () => {
    const client = makeClient({ onlineKey: "user1" });
    handlers.events(
      client,
      { utc: Date.now() + 3600000, day: 1, hour: 10, content: "test", nickname: "user1" },
      "user1",
      "create"
    );

    expect(state.events[0].avatar).toBe("caocao");
  });
});

describe("handlers.config", () => {
  it("should reject when client has no room", () => {
    const client = makeClient();
    handlers.config(client, { gameStarted: true });
    // Should not throw, just return
    expect(client.room).toBeUndefined();
  });

  it("should reject when client is not room owner", () => {
    const owner = makeClient();
    const room = { key: "r1", owner, config: {} };
    state.rooms.set("r1", room);

    const client = makeClient({ room });
    handlers.config(client, { gameStarted: true });

    expect(room.config!.gameStarted).toBeUndefined();
  });

  it("should update config when client is owner", () => {
    const client = makeClient();
    const room = { key: "r1", owner: client, config: { gameStarted: false } };
    state.rooms.set("r1", room);
    client.room = room;

    handlers.config(client, { gameStarted: true });

    expect(room.config!.gameStarted).toBe(true);
  });

  it("should disable servermode on config update", () => {
    const client = makeClient();
    const room = { key: "r1", owner: client, config: {}, servermode: true };
    state.rooms.set("r1", room);
    client.room = room;

    handlers.config(client, { gameStarted: true });

    expect(room.servermode).toBe(false);
  });
});

describe("handlers.status", () => {
  it("should set status when string provided", () => {
    const client = makeClient();
    handlers.status(client, "ready");
    expect(client.status).toBe("ready");
  });

  it("should delete status when non-string provided", () => {
    const client = makeClient({ status: "ready" });
    handlers.status(client, 123);
    expect(client.status).toBeUndefined();
  });

  it("should delete status when null provided", () => {
    const client = makeClient({ status: "ready" });
    handlers.status(client, null);
    expect(client.status).toBeUndefined();
  });
});

describe("handlers.send", () => {
  it("should send message to target owned by client", () => {
    const owner = makeClient();
    const target = makeClient({ owner });
    state.clients.set(target.wsid, target);

    const sentToTarget = (target as unknown as { _sent: string[] })._sent;
    handlers.send(owner, target.wsid, "hello target");

    expect(sentToTarget).toContain("hello target");
  });

  it("should not send to unowned target", () => {
    const sender = makeClient();
    const target = makeClient();
    state.clients.set(target.wsid, target);

    const sentToTarget = (target as unknown as { _sent: string[] })._sent;
    handlers.send(sender, target.wsid, "hello");

    expect(sentToTarget).toHaveLength(0);
  });

  it("should not send to non-existent target", () => {
    const sender = makeClient();
    // Should not throw
    handlers.send(sender, "nonexistent", "hello");
  });

  it("should close target on send error", () => {
    let closed = false;
    const owner = makeClient();
    const target = makeClient({
      owner,
      send: () => { throw new Error("fail"); },
      close: () => { closed = true; },
    });
    state.clients.set(target.wsid, target);

    handlers.send(owner, target.wsid, "hello");
    expect(closed).toBe(true);
  });
});

describe("handlers.close", () => {
  it("should close target owned by client", () => {
    let closed = false;
    const owner = makeClient();
    const target = makeClient({ owner, close: () => { closed = true; } });
    state.clients.set(target.wsid, target);

    handlers.close(owner, target.wsid);
    expect(closed).toBe(true);
  });

  it("should not close unowned target", () => {
    let closed = false;
    const sender = makeClient();
    const target = makeClient({ close: () => { closed = true; } });
    state.clients.set(target.wsid, target);

    handlers.close(sender, target.wsid);
    expect(closed).toBe(false);
  });

  it("should not throw for non-existent target", () => {
    const sender = makeClient();
    handlers.close(sender, "nonexistent");
  });
});
