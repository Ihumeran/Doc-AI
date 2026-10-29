import { useCallback, useEffect, useRef, useState } from "react";
import { createWatchDecoder, EMPTY_WATCH, mergeWatchPacket, WATCH_RX, WATCH_SERVICE, WATCH_TX, watchTimeCommand, type WatchState } from "@/lib/watch-protocol";

// Narrow Web Bluetooth interfaces keep optional browser support out of the SSR graph.
interface Characteristic extends EventTarget {
  value?: DataView;
  properties: { write: boolean; writeWithoutResponse: boolean };
  startNotifications(): Promise<Characteristic>;
  stopNotifications(): Promise<Characteristic>;
  writeValueWithResponse(value: Uint8Array): Promise<void>;
  writeValueWithoutResponse(value: Uint8Array): Promise<void>;
}
interface WatchDevice extends EventTarget {
  name?: string;
  gatt?: {
    connected: boolean;
    connect(): Promise<{ getPrimaryService(uuid: string): Promise<{ getCharacteristic(uuid: string): Promise<Characteristic> }> }>;
    disconnect(): void;
  };
}
interface BluetoothApi {
  requestDevice(options: { filters: ({ name: string } | { services: string[] })[]; optionalServices: string[] }): Promise<WatchDevice>;
}
type Status = "disconnected" | "scanning" | "connecting" | "connected";
type Session = { device: WatchDevice; rx: Characteristic | null; tx: Characteristic | null; onData: EventListener; onDisconnect: EventListener };

export function useWatch() {
  const [status, setStatus] = useState<Status>("disconnected");
  const [supported, setSupported] = useState<boolean | null>(null);
  const [watch, setWatch] = useState<WatchState>(EMPTY_WATCH);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [now, setNow] = useState(0);
  const session = useRef<Session | null>(null);
  const generation = useRef(0);
  const connecting = useRef(false);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const cleanup = useCallback(() => {
    const s = session.current;
    session.current = null;
    if (!s) return;
    s.tx?.removeEventListener("characteristicvaluechanged", s.onData);
    s.device.removeEventListener("gattserverdisconnected", s.onDisconnect);
    if (s.device.gatt?.connected) {
      void s.tx?.stopNotifications().catch(() => {});
      s.device.gatt.disconnect();
    }
  }, []);

  useEffect(() => {
    setSupported(window.isSecureContext && "bluetooth" in navigator);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(tick); generation.current++; cleanup(); };
  }, [cleanup]);

  const write = useCallback(async (command: string, rx: Characteristic) => {
    const bytes = new TextEncoder().encode(command);
    // Short protocol commands fit a typical UART buffer; avoid partial command writes.
    if (bytes.length > 180) throw new Error("Watch message is too long.");
    if (rx.properties.write) await rx.writeValueWithResponse(bytes);
    else if (rx.properties.writeWithoutResponse) await rx.writeValueWithoutResponse(bytes);
    else throw new Error("The watch command channel is not writable.");
  }, []);

  const sendCommand = useCallback(async (command: string) => {
    const s = session.current;
    if (!s?.rx || !s.device.gatt?.connected) { setError("Connect the smartwatch first."); return false; }
    const rx = s.rx;
    setPending(true); setError(null); setNotice(null);
    const task = queue.current.catch(() => {}).then(async () => {
      if (session.current !== s || !s.device.gatt?.connected) throw new Error("The watch disconnected. Reconnect and try again.");
      await write(command, rx);
    });
    queue.current = task;
    try { await task; setNotice(`Sent to watch: ${command.split(":")[0]}`); return true; }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't send the watch command."); return false; }
    finally { setPending(false); }
  }, [write]);

  const disconnect = useCallback(() => {
    generation.current++; connecting.current = false; cleanup(); setStatus("disconnected"); setWatch(EMPTY_WATCH); setNotice(null);
  }, [cleanup]);

  const connect = useCallback(async () => {
    if (connecting.current || session.current?.device.gatt?.connected) return;
    const bluetooth = (navigator as Navigator & { bluetooth?: BluetoothApi }).bluetooth;
    if (!window.isSecureContext || !bluetooth) {
      setError("Bluetooth requires Chrome or Edge on a supported computer or Android device, on a secure page. Safari and iPhone browsers aren't supported."); return;
    }
    connecting.current = true;
    const attempt = ++generation.current;
    setError(null); setNotice(null); setWatch(EMPTY_WATCH); setStatus("scanning");
    try {
      const device = await bluetooth.requestDevice({ filters: [{ name: "Lava OS Watch" }, { services: [WATCH_SERVICE] }], optionalServices: [WATCH_SERVICE] });
      if (attempt !== generation.current) return;
      if (!device.gatt) throw new Error("This watch has no BLE GATT service.");
      setStatus("connecting");
      const decode = createWatchDecoder();
      const onData: EventListener = (event) => {
        if (attempt !== generation.current) return;
        const value = (event.target as Characteristic | null)?.value;
        if (!value) return;
        for (const packet of decode(value)) setWatch((previous) => mergeWatchPacket(previous, packet, Date.now()));
      };
      const onDisconnect: EventListener = () => {
        if (attempt !== generation.current) return;
        generation.current++; cleanup(); setStatus("disconnected"); setWatch(EMPTY_WATCH);
        setError("Watch disconnected. Keep it nearby and reconnect.");
      };
      const s: Session = { device, rx: null, tx: null, onData, onDisconnect };
      session.current = s;
      device.addEventListener("gattserverdisconnected", onDisconnect);
      const server = await device.gatt.connect();
      if (attempt !== generation.current) { device.gatt.disconnect(); return; }
      const service = await server.getPrimaryService(WATCH_SERVICE);
      s.rx = await service.getCharacteristic(WATCH_RX);
      s.tx = await service.getCharacteristic(WATCH_TX);
      if (attempt !== generation.current) return;
      s.tx.addEventListener("characteristicvaluechanged", onData);
      await s.tx.startNotifications();
      if (attempt !== generation.current) return;
      setStatus("connected");
      try { await write(watchTimeCommand(new Date()), s.rx); setNotice("Connected · watch time synchronized"); }
      catch { setError("Connected, but time synchronization failed. Try Sync time."); }
    } catch (e) {
      if (attempt !== generation.current) return;
      cleanup(); setStatus("disconnected");
      const name = e instanceof Error ? e.name : "";
      setError(name === "NotFoundError" ? "No watch selected. Turn on watch Bluetooth and try again." : name === "SecurityError" ? "Bluetooth is blocked in this preview. Open the app in its own tab and allow Bluetooth access." : e instanceof Error ? e.message : "Couldn't connect to the watch.");
    } finally { if (attempt === generation.current) connecting.current = false; }
  }, [cleanup, write]);

  const connected = status === "connected";
  const fresh = connected && watch.receivedAt > 0 && now - watch.receivedAt < 5000;
  const liveHr = connected && watch.hrAt > 0 && now - watch.hrAt < 5000 && (watch.hr ?? 0) > 0 ? watch.hr : undefined;
  const liveSpo2 = connected && watch.spo2At > 0 && now - watch.spo2At < 5000 && (watch.spo2 ?? 0) > 0 ? watch.spo2 : undefined;
  return { status, supported, connected, watch, fresh, liveHr, liveSpo2, error, notice, pending, connect, disconnect, sendCommand };
}