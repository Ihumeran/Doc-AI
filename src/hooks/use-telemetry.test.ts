import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTelemetry } from "./use-telemetry";

afterEach(() => { vi.useRealTimers(); });
describe("BLE measurement and simulation split", () => {
  it("uses measured heart rate 74 and SpO2 98 from the watch", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useTelemetry(undefined, { connected: true, hr: 74, spo2: 98, fall: 0 }));
    act(() => { vi.advanceTimersByTime(1500); });
    expect(result.current.latest).toMatchObject({ hr: 74, spo2: 98, fall: false });
  });
  it("does not invent a live heart rate when the watch has no reading", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useTelemetry(undefined, { connected: true }));
    act(() => { vi.advanceTimersByTime(1500); });
    expect(result.current.latest?.hr).toBe(0);
  });
  it("ties simulated blood pressure to a live fall without overwriting live SpO2", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useTelemetry(undefined, { connected: true, hr: 74, spo2: 98, fall: 1 }));
    act(() => { vi.advanceTimersByTime(1500); });
    expect(result.current.latest?.fall).toBe(true);
    expect(result.current.latest?.sys).toBeGreaterThanOrEqual(132);
    expect(result.current.latest?.sys).toBeLessThanOrEqual(138);
    expect(result.current.latest?.spo2).toBe(98);
  });
  it("keeps SOS fall state active, then clears it on fall 0", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ fall }: { fall: 0 | 2 }) => useTelemetry(undefined, { connected: true, hr: 74, fall }), { initialProps: { fall: 2 } });
    act(() => { vi.advanceTimersByTime(1500); });
    expect(result.current.latest?.fall).toBe(true);
    rerender({ fall: 0 });
    act(() => { vi.advanceTimersByTime(1500); });
    expect(result.current.latest?.fall).toBe(false);
  });
});