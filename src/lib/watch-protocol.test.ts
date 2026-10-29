import { describe, expect, it } from "vitest";
import { createWatchDecoder, EMPTY_WATCH, mergeWatchPacket, parseWatchPacket, WATCH_SERVICE, WATCH_RX, WATCH_TX, watchFaceCommand, watchNotificationCommand, watchTimeCommand } from "./watch-protocol";

const chunk = (text: string) => new DataView(new TextEncoder().encode(text).buffer);
describe("Lava OS Nordic UART protocol", () => {
  it("uses the supplied GATT service and RX/TX UUIDs", () => {
    expect(WATCH_SERVICE.toUpperCase()).toBe("6E400001-B5A3-F393-E0A9-E50E24DCCA9E");
    expect(WATCH_RX.toUpperCase()).toBe("6E400002-B5A3-F393-E0A9-E50E24DCCA9E");
    expect(WATCH_TX.toUpperCase()).toBe("6E400003-B5A3-F393-E0A9-E50E24DCCA9E");
  });
  it("reads the supplied telemetry values", () => {
    expect(parseWatchPacket({ hr: 74, spo2: 98, steps: 3420, cal: 136.8, dist: 2.56, bat: 85, face: 1 })).toEqual({ hr: 74, spo2: 98, steps: 3420, cal: 136.8, dist: 2.56, bat: 85, face: 1 });
  });
  it("preserves HR and battery on a separate fall-start packet", () => {
    const previous = mergeWatchPacket(EMPTY_WATCH, { hr: 74, bat: 85 }, 1000);
    expect(mergeWatchPacket(previous, { fall: 1, sec: 10 }, 2000)).toMatchObject({ hr: 74, bat: 85, hrAt: 1000, fall: 1, sec: 10, fallRevision: 1 });
  });
  it("recognizes SOS state 2 without treating it as dismissal", () => {
    expect(parseWatchPacket({ fall: 2, sec: 0 })).toEqual({ fall: 2, sec: 0 });
  });
  it("recognizes clear state 0", () => {
    expect(mergeWatchPacket({ ...EMPTY_WATCH, fall: 1 }, { fall: 0, sec: 0 }, 1000).fall).toBe(0);
  });
  it("accepts only the three specified watch faces", () => {
    expect([0, 1, 2].map(watchFaceCommand)).toEqual(["FACE:0", "FACE:1", "FACE:2"]);
    expect(() => watchFaceCommand(3)).toThrow();
  });
  it("formats time using the required local clock syntax", () => {
    expect(watchTimeCommand(new Date(2026, 9, 29, 12, 34, 56))).toBe("TIME:2026-10-29 12:34:56");
  });
  it("formats the requested health notification", () => {
    expect(watchNotificationCommand("Doc AI", "Health Alert", "12:34")).toBe("NOTIF:Doc AI:Health Alert:12:34");
    expect(() => watchNotificationCommand("Doc AI", "Bad:field", "12:34")).toThrow();
  });
  it("reassembles fragmented packets and reads adjacent notifications", () => {
    const decode = createWatchDecoder();
    expect(decode(chunk('{"hr":'))).toEqual([]);
    expect(decode(chunk('74}{"fall":1,"sec":10}\n'))).toEqual([{ hr: 74 }, { fall: 1, sec: 10 }]);
  });
  it("drops malformed packets and invalid sensor values", () => {
    const decode = createWatchDecoder();
    expect(decode(chunk('{bad}{"bat":85}'))).toEqual([{ bat: 85 }]);
    expect(parseWatchPacket({ hr: -1, spo2: 101, fall: 3 })).toBeNull();
  });
});