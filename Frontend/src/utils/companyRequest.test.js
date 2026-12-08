import { describe, expect, it } from "vitest";
import { SCREENING_OR_WISH, toPayload, validate } from "./companyRequest.js";

const VALUES = {
  city: "oulu",
  name: "  Example Company ",
  email: " events@example.com ",
  phone: "+358 40 123 4567",
  purpose: "  ",
  screeningId: "42",
  wish: "",
};

describe("company request", () => {
  it("trims the values and sends empty optional fields as null", () => {
    expect(toPayload(VALUES)).toEqual({
      city: "oulu",
      name: "Example Company",
      email: "events@example.com",
      phone: "+358 40 123 4567",
      purpose: null,
      screeningId: 42,
      wish: null,
    });
  });

  it("accepts a request with a screening, a wish, or both", () => {
    expect(validate(toPayload(VALUES))).toEqual({});
    expect(validate(toPayload({ ...VALUES, screeningId: "", wish: "Any film in March" }))).toEqual({});
    expect(validate(toPayload({ ...VALUES, wish: "Evening, please" }))).toEqual({});
  });

  it("reports missing required fields and a missing screening or wish", () => {
    const empty = { city: "", name: " ", email: "", phone: "", purpose: "", screeningId: "", wish: " " };
    expect(Object.keys(validate(toPayload(empty))).sort()).toEqual([
      "city",
      "email",
      "name",
      "phone",
      "screeningId",
    ]);
    expect(validate(toPayload({ ...VALUES, screeningId: "" })).screeningId).toBe(SCREENING_OR_WISH);
  });

  it("checks the e-mail and phone formats like the API", () => {
    const check = (overrides) => Object.keys(validate(toPayload({ ...VALUES, ...overrides })));
    expect(check({ email: "events@example" })).toEqual(["email"]);
    expect(check({ phone: "12345" })).toEqual(["phone"]);
    expect(check({ phone: "123456!" })).toEqual(["phone"]);
    expect(check({ phone: "1".repeat(21) })).toEqual(["phone"]);
    expect(check({ phone: "(040) 123-456" })).toEqual([]);
  });

  it("counts characters for the length limits", () => {
    const check = (overrides) => Object.keys(validate(toPayload({ ...VALUES, ...overrides })));
    expect(check({ name: "x".repeat(100) })).toEqual([]);
    expect(check({ name: "x".repeat(101) })).toEqual(["name"]);
    expect(check({ name: "🎬".repeat(100) })).toEqual([]);
    expect(check({ purpose: "x".repeat(501) })).toEqual(["purpose"]);
    expect(check({ wish: "x".repeat(1001) })).toEqual(["wish"]);
  });
});
