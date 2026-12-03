import { describe, expect, it } from "vitest";
import { formatTime, getDayKey } from "./format.js";
import { screeningTimes } from "./screeningTimes.js";

function helsinkiTimes(startsAt) {
  const { doorsOpen, adsStart, movieStart } = screeningTimes(startsAt);
  return [doorsOpen, adsStart, movieStart].map(formatTime);
}

describe("screeningTimes", () => {
  it("opens the doors 27 and starts the ads 12 minutes before a 19:00 movie", () => {
    expect(helsinkiTimes("2026-11-12T19:00:00+02:00")).toEqual(["18:33", "18:48", "19:00"]);
  });

  it("opens the doors on the previous day for a screening at 00:10", () => {
    const { doorsOpen } = screeningTimes("2026-11-13T00:10:00+02:00");
    expect(helsinkiTimes("2026-11-13T00:10:00+02:00")).toEqual(["23:43", "23:58", "00:10"]);
    expect(getDayKey(doorsOpen)).toBe("2026-11-12");
  });

  // Helsinki moves from 03:00 winter time (+02:00) to 04:00 summer time (+03:00).
  it("counts real minutes across the DST change on 29 March 2026", () => {
    expect(helsinkiTimes("2026-03-29T04:20:00+03:00")).toEqual(["02:53", "04:08", "04:20"]);
  });

  it("accepts a Date as well as an ISO string", () => {
    const { movieStart } = screeningTimes(new Date("2026-11-12T17:00:00Z"));
    expect(movieStart.toISOString()).toBe("2026-11-12T17:00:00.000Z");
  });
});
