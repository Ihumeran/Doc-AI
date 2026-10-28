import { describe, expect, it } from "vitest";
import { formatOMR } from "./omr";

describe("formatOMR", () => {
  it("shows prices in OMR with 3 decimals", () => {
    expect(formatOMR(1.25)).toBe("1.250 OMR");
  });
  it("never uses USD", () => {
    expect(formatOMR(3)).not.toMatch(/\$|USD/);
  });
  it("marks zero-cost remedies as free", () => {
    expect(formatOMR(0)).toBe("Free (home remedy)");
  });
  it("handles missing prices", () => {
    expect(formatOMR(null)).toBe("Price n/a");
  });
});
