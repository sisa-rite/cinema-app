import { describe, expect, it } from "vitest";
import { loyaltyDiscounts, ticketsTotal } from "./tickets.js";

const PRICES = { adult: 12.5, child: 6.25 };

function types(adult, child = 0) {
  return { adult, child, seatCount: adult + child };
}

describe("loyaltyDiscounts", () => {
  it("counts no discount before the 10th position", () => {
    expect(loyaltyDiscounts(10, types(9), 0)).toEqual({ positions: 0, applied: 0 });
    expect(loyaltyDiscounts(5, types(4), 0)).toEqual({ positions: 0, applied: 0 });
  });

  it("counts every 10th position in one order", () => {
    expect(loyaltyDiscounts(1, types(1), 0)).toEqual({ positions: 1, applied: 1 });
    expect(loyaltyDiscounts(10, types(25), 0)).toEqual({ positions: 2, applied: 2 });
    expect(loyaltyDiscounts(1, types(21), 0)).toEqual({ positions: 3, applied: 3 });
  });

  it("never gives a discount to child tickets", () => {
    expect(loyaltyDiscounts(1, types(0, 1), 0)).toEqual({ positions: 1, applied: 0 });
    expect(loyaltyDiscounts(10, types(1, 19), 0)).toEqual({ positions: 2, applied: 1 });
  });

  it("lets wheelchair spaces take a discount", () => {
    expect(loyaltyDiscounts(1, types(0, 1), 1)).toEqual({ positions: 1, applied: 1 });
  });
});

describe("ticketsTotal", () => {
  it("adds adult, child and wheelchair tickets", () => {
    expect(ticketsTotal(PRICES, types(2, 1), 1)).toBe(43.75);
  });

  it("matches the backend total for 25 tickets with two discounts", () => {
    const { applied } = loyaltyDiscounts(10, types(25), 0);
    expect(ticketsTotal(PRICES, types(25), 0, applied)).toBe(23 * 12.5 + 2 * 6.25);
  });

  it("matches the backend worked example of 8 adult and 2 child tickets", () => {
    const { applied } = loyaltyDiscounts(10, types(8, 2), 0);
    expect(ticketsTotal(PRICES, types(8, 2), 0, applied)).toBe(106.25);
  });
});
