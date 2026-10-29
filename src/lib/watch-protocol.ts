export const WATCH_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
export const WATCH_RX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
export const WATCH_TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

export type WatchPacket = {
  hr?: number; spo2?: number; steps?: number; cal?: number; dist?: number;
  bat?: number; face?: 0 | 1 | 2; fall?: 0 | 1 | 2; sec?: number;
};
export type WatchState = WatchPacket & { receivedAt: number; hrAt: number; spo2At: number; fallRevision: number };
export const EMPTY_WATCH: WatchState = { receivedAt: 0, hrAt: 0, spo2At: 0, fallRevision: 0 };

export function parseWatchPacket(value: unknown): WatchPacket | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const packet: WatchPacket = {};
  const ranges: Record<string, readonly [number, number]> = { hr: [0, 250], spo2: [0, 100], steps: [0, 1e7], cal: [0, 1e6], dist: [0, 1e5], bat: [0, 100], sec: [0, 3600] };
  for (const [key, [min, max]] of Object.entries(ranges)) {
    const v = input[key];
    if (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max) Object.assign(packet, { [key]: v });
  }
  for (const key of ["face", "fall"] as const) {
    const v = input[key];
    if (v === 0 || v === 1 || v === 2) packet[key] = v;
  }
  return Object.keys(packet).length ? packet : null;
}

export function mergeWatchPacket(state: WatchState, packet: WatchPacket, now: number): WatchState {
  return {
    ...state, ...packet, receivedAt: now,
    hrAt: packet.hr !== undefined ? now : state.hrAt,
    spo2At: packet.spo2 !== undefined ? now : state.spo2At,
    fallRevision: packet.fall !== undefined ? state.fallRevision + 1 : state.fallRevision,
  };
}

/** GATT chunks may split a JSON object or contain several adjacent objects. */
export function createWatchDecoder() {
  const decoder = new TextDecoder();
  let buffer = "";
  return (chunk: DataView): WatchPacket[] => {
    buffer += decoder.decode(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength), { stream: true });
    const packets: WatchPacket[] = [];
    let start = -1, depth = 0, quoted = false, escaped = false, consumed = 0;
    for (let i = 0; i < buffer.length; i++) {
      const c = buffer[i];
      if (start < 0) { if (c === "{") { start = i; depth = 1; } else consumed = i + 1; continue; }
      if (quoted) { if (escaped) escaped = false; else if (c === "\\") escaped = true; else if (c === '"') quoted = false; continue; }
      if (c === '"') quoted = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        try { const packet = parseWatchPacket(JSON.parse(buffer.slice(start, i + 1))); if (packet) packets.push(packet); } catch { /* Drop malformed complete packet. */ }
        consumed = i + 1; start = -1;
      }
    }
    buffer = buffer.slice(consumed);
    if (buffer.length > 8192) buffer = "";
    return packets;
  };
}

export function watchTimeCommand(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `TIME:${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function watchFaceCommand(face: number) {
  if (face !== 0 && face !== 1 && face !== 2) throw new Error("Choose watch face 0, 1 or 2.");
  return `FACE:${face}`;
}

export function watchNotificationCommand(app: string, message: string, time: string) {
  if (!app.trim() || !message.trim() || /[:\r\n]/.test(app + message) || !/^\d{2}:\d{2}$/.test(time)) throw new Error("Notification fields cannot contain colons or line breaks.");
  return `NOTIF:${app}:${message}:${time}`;
}