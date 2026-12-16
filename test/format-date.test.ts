import { expect, it } from "vitest";
import { formatDate } from "@/lib/format-date";

it("pads calendar dates and keeps UTC midnight on its original day", () => {
  expect(formatDate("2027-01-02")).toBe("01-02-2027");
  expect(formatDate(new Date("2028-02-29T00:00:00Z"))).toBe("02-29-2028");
});

it("keeps UTC seconds in Stripe delivery times", () => {
  expect(formatDate("2026-12-31T20:10:05-05:00", "utcTime")).toBe("01-01-2027 01:10:05");
});

it("uses the local calendar day with the local clock", () => {
  const local = new Date(2027, 0, 2, 20, 15);
  expect(formatDate(local, "local")).toBe("01-02-2027");
  expect(formatDate(local, "localTime")).toMatch(/^01-02-2027 8:15\sPM$/);
});
