import { describe, it, expect, beforeEach } from "vitest";
import type { Client } from "../types.js";
import { state } from "../state.js";
import { util } from "../util.js";

function resetState() {
  state.clients.clear();
  state.rooms.clear();
  state.events.length = 0;
  state.banned.bannedIps.clear();
  state.banned.bannedKeys.clear();
  state.banned.bannedKeyWords.length = 0;
}

beforeEach(() => {
  resetState();
});

describe("util.nickname", () => {
  it("should truncate string to 12 characters", () => {
    expect(util.nickname("abcdefghijklmnop")).toBe("abcdefghijkl");
  });

  it("should return default for non-string", () => {
    expect(util.nickname(123)).toBe("无名玩家");
    expect(util.nickname(null)).toBe("无名玩家");
    expect(util.nickname(undefined)).toBe("无名玩家");
  });

  it("should return same string if <= 12 chars", () => {
    expect(util.nickname("hello")).toBe("hello");
  });

  it("should handle empty string", () => {
    expect(util.nickname("")).toBe("");
  });
});

describe("util.isBanned", () => {
  it("should return false when no banned keywords", () => {
    expect(util.isBanned("hello world")).toBe(false);
  });

  it("should return true when content contains banned keyword", () => {
    state.banned.bannedKeyWords.push("bad");
    expect(util.isBanned("this is bad content")).toBe(true);
  });

  it("should return false when content does not contain banned keyword", () => {
    state.banned.bannedKeyWords.push("bad");
    expect(util.isBanned("this is good content")).toBe(false);
  });
});

describe("util.newId", () => {
  it("should return a string of length 10", () => {
    const id = util.newId();
    expect(id).toHaveLength(10);
    expect(Number(id)).toBeGreaterThanOrEqual(1e9);
  });

  it("should return unique ids", () => {
    const ids = new Set(Array.from({ length: 100 }, () => util.newId()));
    expect(ids.size).toBe(100);
  });
});

describe("util.buildRoomList", () => {
  it("should return empty array when no rooms", () => {
    expect(util.buildRoomList()).toEqual([]);
  });

  it("should include room with owner and config", () => {
    const sent: unknown[][] = [];
    const mockClient = {
      nickname: "owner",
      avatar: "caocao",
      send: (data: string) => sent.push(JSON.parse(data)),
      close: () => {},
    } as unknown as Client;
    state.rooms.set("room1", {
      key: "room1",
      owner: mockClient,
      config: { gameStarted: false },
    });
    const list = util.buildRoomList();
    expect(list).toHaveLength(1);
    expect(list[0]).toEqual(["owner", "caocao", { gameStarted: false }, 0, "room1"]);
  });

  it("should include servermode rooms as 'server'", () => {
    state.rooms.set("srv1", { key: "srv1", servermode: true });
    const list = util.buildRoomList();
    expect(list).toEqual(["server"]);
  });

  it("should send reloadroom to owner when count is 0", () => {
    const sent: unknown[][] = [];
    const mockClient = {
      nickname: "owner",
      avatar: "caocao",
      send: (data: string) => sent.push(JSON.parse(data)),
    } as unknown as Client;
    state.rooms.set("room1", {
      key: "room1",
      owner: mockClient,
      config: { gameStarted: false },
    });
    util.buildRoomList();
    expect(sent[0][0]).toBe("reloadroom");
  });

  it("should count clients in rooms correctly", () => {
    const sent: unknown[][] = [];
    const owner = {
      nickname: "owner",
      avatar: "caocao",
      send: (data: string) => sent.push(JSON.parse(data)),
      close: () => {},
    } as unknown as Client;
    const room = { key: "room1", owner, config: { gameStarted: false } };
    state.rooms.set("room1", room);

    const client1 = { room, servermode: false } as Client;
    const client2 = { room, servermode: false } as Client;
    state.clients.set("c1", client1);
    state.clients.set("c2", client2);

    const list = util.buildRoomList();
    expect(list[0]).toEqual(["owner", "caocao", { gameStarted: false }, 2, "room1"]);
  });

  it("should not count servermode clients", () => {
    const sent: unknown[][] = [];
    const owner = {
      nickname: "owner",
      avatar: "caocao",
      send: (data: string) => sent.push(JSON.parse(data)),
      close: () => {},
    } as unknown as Client;
    const room = { key: "room1", owner, config: { gameStarted: false } };
    state.rooms.set("room1", room);

    const client1 = { room, servermode: true } as Client;
    state.clients.set("c1", client1);

    const list = util.buildRoomList();
    expect(list[0]).toEqual(["owner", "caocao", { gameStarted: false }, 0, "room1"]);
  });
});

describe("util.buildClientList", () => {
  it("should return empty array when no clients", () => {
    expect(util.buildClientList()).toEqual([]);
  });

  it("should return client info", () => {
    state.clients.set("id1", {
      nickname: "player1",
      avatar: "caocao",
      room: undefined,
      status: "ready",
      wsid: "id1",
      onlineKey: "key1",
    } as unknown as Client);

    const list = util.buildClientList();
    expect(list).toEqual([
      ["player1", "caocao", true, "ready", "id1", "key1"],
    ]);
  });

  it("should show !room for clients in rooms", () => {
    const room = { key: "r1" };
    state.clients.set("id1", {
      nickname: "player1",
      avatar: "caocao",
      room,
      wsid: "id1",
    } as unknown as Client);

    const list = util.buildClientList();
    expect(list[0][2]).toBe(false);
  });
});

describe("util.checkEvents", () => {
  it("should remove expired events", () => {
    const now = Date.now();
    state.events.push(
      { id: "1", creator: "a", nickname: "a", avatar: "a", utc: now - 1000, day: 1, hour: 1, content: "expired", members: ["a"] },
      { id: "2", creator: "b", nickname: "b", avatar: "b", utc: now + 10000, day: 1, hour: 1, content: "active", members: ["b"] }
    );
    const result = util.checkEvents();
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("2");
  });

  it("should return all events when none expired", () => {
    const now = Date.now();
    state.events.push(
      { id: "1", creator: "a", nickname: "a", avatar: "a", utc: now + 10000, day: 1, hour: 1, content: "active1", members: ["a"] },
      { id: "2", creator: "b", nickname: "b", avatar: "b", utc: now + 20000, day: 1, hour: 1, content: "active2", members: ["b"] }
    );
    const result = util.checkEvents();
    expect(result).toHaveLength(2);
  });
});

describe("util.sendl", () => {
  it("should send JSON stringified args", () => {
    const sent: string[] = [];
    const client = { send: (d: string) => sent.push(d) } as Client;
    util.sendl(client, "test", 1, "hello");
    expect(sent[0]).toBe(JSON.stringify(["test", 1, "hello"]));
  });

  it("should close client on send error", () => {
    let closed = false;
    const client = {
      send: () => { throw new Error("fail"); },
      close: () => { closed = true; },
    } as unknown as Client;
    util.sendl(client, "test");
    expect(closed).toBe(true);
  });
});
