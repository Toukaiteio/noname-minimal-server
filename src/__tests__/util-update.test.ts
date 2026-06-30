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

describe("util.updateRooms", () => {
  it("should send updaterooms to clients not in a room", () => {
    const sent: string[] = [];
    state.clients.set("c1", {
      nickname: "p1",
      avatar: "a",
      room: undefined,
      wsid: "c1",
      send: (d: string) => sent.push(d),
    } as unknown as Client);

    util.updateRooms();
    expect(sent).toHaveLength(1);
    const parsed = JSON.parse(sent[0]);
    expect(parsed[0]).toBe("updaterooms");
  });

  it("should not send updaterooms to clients in a room", () => {
    const sent: string[] = [];
    const room = { key: "r1" };
    state.clients.set("c1", {
      nickname: "p1",
      avatar: "a",
      room,
      wsid: "c1",
      send: (d: string) => sent.push(d),
    } as unknown as Client);

    util.updateRooms();
    expect(sent).toHaveLength(0);
  });
});

describe("util.updateClients", () => {
  it("should send updateclients to clients not in a room", () => {
    const sent: string[] = [];
    state.clients.set("c1", {
      nickname: "p1",
      avatar: "a",
      room: undefined,
      wsid: "c1",
      send: (d: string) => sent.push(d),
    } as unknown as Client);

    util.updateClients();
    expect(sent).toHaveLength(1);
    const parsed = JSON.parse(sent[0]);
    expect(parsed[0]).toBe("updateclients");
  });

  it("should not send updateclients to clients in a room", () => {
    const sent: string[] = [];
    const room = { key: "r1" };
    state.clients.set("c1", {
      nickname: "p1",
      avatar: "a",
      room,
      wsid: "c1",
      send: (d: string) => sent.push(d),
    } as unknown as Client);

    util.updateClients();
    expect(sent).toHaveLength(0);
  });
});

describe("util.updateEvents", () => {
  it("should send updateevents to clients not in a room", () => {
    const sent: string[] = [];
    state.clients.set("c1", {
      nickname: "p1",
      avatar: "a",
      room: undefined,
      wsid: "c1",
      send: (d: string) => sent.push(d),
    } as unknown as Client);

    util.updateEvents();
    expect(sent).toHaveLength(1);
    const parsed = JSON.parse(sent[0]);
    expect(parsed[0]).toBe("updateevents");
  });

  it("should remove expired events before sending", () => {
    const now = Date.now();
    state.events.push(
      { id: "1", creator: "a", nickname: "a", avatar: "a", utc: now - 1000, day: 1, hour: 1, content: "expired", members: ["a"] }
    );
    const sent: string[] = [];
    state.clients.set("c1", {
      nickname: "p1",
      avatar: "a",
      room: undefined,
      wsid: "c1",
      send: (d: string) => sent.push(d),
    } as unknown as Client);

    util.updateEvents();
    const parsed = JSON.parse(sent[0]);
    expect(parsed[1]).toEqual([]);
  });
});
