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

import { priceLabel } from "./omr";
describe("priceLabel", () => {
  it("uses the MOH database price", () => {
    expect(priceLabel({ category: "conventional", product_query: "ADOL", price: { omr: 0.36 } })).toBe("0.360 OMR");
  });
  it("never invents a price when the medicine is not in the database", () => {
    expect(priceLabel({ category: "conventional", product_query: "UNKNOWN", price: null })).toBe("Not on MOH price list");
  });
  it("home remedies are free", () => {
    expect(priceLabel({ category: "diy", product_query: "", price: null })).toBe("Free (home remedy)");
  });
});
