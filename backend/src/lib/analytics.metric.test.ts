import test from "node:test";
import assert from "node:assert/strict";
import { calculateCancellationRate, calculateNoShowRate, calculatePercentChange, countCancellationsByActor, effectiveAvailabilityMinutes, parseSastDateRange, savedAppointmentMinutes, sumCompletedSavedPrices } from "./analytics.metric.js";

test("hand-calculated revenue only sums saved prices from completed appointments", () => {
  const rows = [
    { status: "COMPLETED", priceAtBooking: { toString: () => "120.00" } },
    { status: "COMPLETED", priceAtBooking: { toString: () => "80.00" } },
    { status: "CANCELLED", priceAtBooking: { toString: () => "500.00" } },
    { status: "COMPLETED", priceAtBooking: null },
  ];
  assert.equal(sumCompletedSavedPrices(rows), 200);
});

test("cancellation source counts include system and unspecified actors", () => {
  const counts = countCancellationsByActor([
    { cancelledBy: "CUSTOMER" },
    { cancelledBy: "STAFF" },
    { cancelledBy: "OWNER" },
    { cancelledBy: "PROVIDER" },
    { cancelledBy: "SYSTEM" },
    { cancelledBy: null },
  ]);
  assert.deepEqual(counts, { customer: 1, staff: 1, owner: 1, provider: 1, system: 1, unknown: 1 });
  assert.equal(Object.values(counts).reduce((sum, count) => sum + count, 0), 6);
});

test("analytics comparison rates match hand-calculated values and handle empty baselines", () => {
  assert.equal(calculateCancellationRate(1, 50), 2);
  assert.equal(calculateCancellationRate(11, 180), 6.1);
  assert.equal(calculateCancellationRate(1, 0), null);
  assert.equal(calculatePercentChange(109, 100), 9);
  assert.equal(calculatePercentChange(91, 100), -9);
  assert.equal(calculatePercentChange(100, 0), null);
  assert.equal(calculateNoShowRate(177, 7), 3.8);
  assert.equal(calculateNoShowRate(0, 0), null);
});

test("historical minutes use the saved appointment interval and do not fall back to today's service duration", () => {
  assert.equal(savedAppointmentMinutes({ scheduledStart: new Date("2026-12-07T08:00:00Z"), scheduledEnd: new Date("2026-12-07T09:45:00Z") }), 105);
  assert.equal(savedAppointmentMinutes({ scheduledStart: new Date("2026-12-07T08:00:00Z"), scheduledEnd: null }), 0);
});

test("SAST range includes both calendar dates and rejects invalid or excessive ranges", () => {
  const range = parseSastDateRange("2026-12-07", "2026-12-08");
  assert.ok(range);
  assert.equal(range.from.toISOString(), "2026-12-06T22:00:00.000Z");
  assert.equal(range.to.toISOString(), "2026-12-08T22:00:00.000Z");
  assert.equal(parseSastDateRange("2026-02-30", "2026-03-01"), null);
  assert.equal(parseSastDateRange("2026-12-09", "2026-12-08"), null);
  assert.equal(parseSastDateRange("2024-01-01", "2025-01-02"), null);
});

test("effective hours subtract overlapping time off once and clip to the report range", () => {
  const from = new Date("2026-12-06T22:00:00Z"); // Monday 00:00 SAST
  const to = new Date("2026-12-07T22:00:00Z");
  const hours = effectiveAvailabilityMinutes([{ dayOfWeek: 1, startTime: "09:00", endTime: "17:00", active: true }], from, to, [
    { startsAt: new Date("2026-12-07T08:00:00Z"), endsAt: new Date("2026-12-07T10:00:00Z") }, // 10:00–12:00 SAST
    { startsAt: new Date("2026-12-07T09:00:00Z"), endsAt: new Date("2026-12-07T11:00:00Z") }, // overlaps to 13:00
  ]);
  assert.equal(hours, 360); // 8 scheduled hours less 3 hours off
  assert.equal(effectiveAvailabilityMinutes([], from, to, []), 0);
});
