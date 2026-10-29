import { useState } from "react";
import { Battery, Bluetooth, BluetoothOff, Clock, Search, Send, Watch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { watchFaceCommand, watchNotificationCommand, watchTimeCommand } from "@/lib/watch-protocol";
import type { useWatch } from "@/hooks/use-watch";

export function WatchControls({ connection }: { connection: ReturnType<typeof useWatch> }) {
  const [message, setMessage] = useState("Health Alert");
  const [localError, setLocalError] = useState<string | null>(null);
  const c = connection;
  const connecting = c.status === "scanning" || c.status === "connecting";
  const statusLabel = { connected: "Connected", disconnected: "Disconnected", scanning: "Scanning", connecting: "Connecting" }[c.status];
  const notify = () => {
    setLocalError(null);
    try {
      const time = new Date().toTimeString().slice(0, 5);
      void c.sendCommand(watchNotificationCommand("Doc AI", message, time));
    } catch (e) { setLocalError(e instanceof Error ? e.message : "Invalid notification."); }
  };
  return (
    <section aria-label="Smartwatch controls" className="col-span-2 border-b border-border pb-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-mono text-sm flex items-center gap-2"><Watch className="size-4 text-primary" />LAVA OS WATCH</h2>
        <span role="status" className={`font-mono text-xs flex items-center gap-2 ${c.connected ? "text-conv" : "text-muted-foreground"}`}>
          {c.connected ? <Bluetooth className="size-3.5" /> : <BluetoothOff className="size-3.5" />}{statusLabel}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-2 mt-3 text-xs font-mono text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className={`size-2 rounded-full ${c.fresh ? "bg-conv" : "bg-muted-foreground"}`} />{c.fresh ? "Receiving data" : c.connected ? "Waiting for data" : "No live data"}</span>
        <span title="Web Bluetooth does not expose signal strength">RSSI: unavailable</span>
        {c.connected && <span className="flex items-center gap-1"><Battery className="size-3.5" />{c.watch.bat !== undefined ? `${c.watch.bat}%` : "—"}</span>}
        {c.connected && c.watch.steps !== undefined && <span>{c.watch.steps.toLocaleString()} steps</span>}
        {c.connected && c.watch.dist !== undefined && <span>{c.watch.dist} km</span>}
        {c.connected && c.watch.cal !== undefined && <span>{c.watch.cal} kcal</span>}
      </div>
      {c.connected && <>
        <div className="flex flex-wrap gap-2 mt-3">
          <Button size="sm" variant="outline" disabled={c.pending} onClick={() => c.sendCommand(watchTimeCommand(new Date()))}><Clock className="size-4" />Sync time</Button>
          <Button size="sm" variant="outline" disabled={c.pending} onClick={() => c.sendCommand("FIND:1")}><Search className="size-4" />Find watch</Button>
          <Button size="sm" variant="ghost" onClick={c.disconnect}><BluetoothOff className="size-4" />Disconnect</Button>
        </div>
        <div role="group" aria-label="Watch face" className="mt-3 flex items-center gap-2 flex-wrap">
          <span className="text-xs text-muted-foreground">Watch face</span>
          {([0, 1, 2] as const).map((face) => <Button key={face} size="sm" variant={c.watch.face === face ? "secondary" : "outline"} aria-pressed={c.watch.face === face} disabled={c.pending} onClick={() => c.sendCommand(watchFaceCommand(face))}>Face {face}</Button>)}
        </div>
        <form className="flex gap-2 mt-3" onSubmit={(e) => { e.preventDefault(); notify(); }}>
          <Input aria-label="Watch notification" className="min-w-0" value={message} maxLength={100} onChange={(e) => setMessage(e.target.value)} />
          <Button type="submit" size="icon" title="Send notification to watch" aria-label="Send notification to watch" disabled={c.pending || !message.trim()}><Send className="size-4" /></Button>
        </form>
      </>}
      {!c.connected && c.supported === false && <p className="text-xs text-warn mt-3">Use Chrome or Edge on a supported computer or Android device. Bluetooth is unavailable in Safari and iPhone browsers.</p>}
      {!c.connected && !connecting && <p className="text-xs text-muted-foreground mt-3">If Bluetooth is blocked here, open the app in its own tab and allow Bluetooth access.</p>}
      {(c.error || localError) && <p role="alert" className="text-sm text-destructive mt-3 break-words">{localError || c.error}</p>}
      {c.notice && <p className="text-xs text-conv mt-3" role="status">{c.notice}</p>}
    </section>
  );
}