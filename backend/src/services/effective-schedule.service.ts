import type { Prisma } from "../generated/prisma/client.js";
import type { ScheduleRange } from "../lib/phase1-validation.js";
import { validScheduleRange } from "../lib/phase1-validation.js";
import { BOOKING_TIME_ZONE } from "../lib/time.js";
import { availabilityIntervalsForRange, intersectAvailabilityWindows, subtractTimeOff } from "./availability.service.js";
import { ScheduleError } from "./schedule.service.js";

export type ScheduleResource = { kind: "sole"; id: string } | { kind: "business"; id: string; staffId?: string };
const hours = { dayOfWeek: true, startTime: true, endTime: true, active: true } as const;

/** Internal reader: callers authorize resource IDs before exposing results.
 * effectiveIntervals are working capacity minus leave, NOT free booking slots.
 * weeklyAvailability retains fixed-grid anchors; never generate starts from the subtracted intervals.
 */
export async function readEffectiveSchedule(db: Prisma.TransactionClient, resource: ScheduleResource, range: ScheduleRange) {
  if (!validScheduleRange(range.from, range.to)) throw new ScheduleError("Choose a valid schedule range of at most 366 days", 400);
  const provider = resource.kind === "sole"
    ? await db.soleProvider.findUnique({ where: { id: resource.id }, select: { timeZone: true, availability: { select: hours } } })
    : await db.business.findUnique({ where: { id: resource.id }, select: { timeZone: true, availability: { select: hours } } });
  if (!provider) throw new ScheduleError("Provider not found", 404);
  if (provider.timeZone !== BOOKING_TIME_ZONE) throw new ScheduleError("This provider's booking timezone is not supported yet", 422);
  let weeklyAvailability = provider.availability;
  let active = true;
  let inheritsBusinessSchedule: boolean | null = null;
  if (resource.kind === "business" && resource.staffId) {
    const staff = await db.businessStaff.findFirst({ where: { id: resource.staffId, businessId: resource.id },
      select: { active: true, inheritsBusinessHours: true, availability: { select: hours } } });
    if (!staff) throw new ScheduleError("Staff member not found", 404);
    active = staff.active;
    inheritsBusinessSchedule = staff.inheritsBusinessHours;
    weeklyAvailability = active ? Array.from({ length: 7 }, (_, day) => intersectAvailabilityWindows(
      provider.availability, staff.availability, day, staff.inheritsBusinessHours,
    )).flat() : [];
  }
  const scope: Prisma.TimeOffWhereInput = resource.kind === "sole"
    ? { soleProviderId: resource.id }
    : resource.staffId ? { OR: [{ businessId: resource.id }, { staffId: resource.staffId }] } : { businessId: resource.id };
  const blocks = await db.timeOff.findMany({ where: { ...scope, startsAt: { lt: range.to }, endsAt: { gt: range.from } },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }], take: 501,
    select: { id: true, startsAt: true, endsAt: true, businessId: true, staffId: true } });
  if (blocks.length > 500) throw new ScheduleError("Too many time-off records. Narrow the schedule range.", 422);
  // Private reasons/creator IDs never cross this shared/public scheduling boundary.
  const timeOff = blocks.map(block => ({ id: block.id, startsAt: block.startsAt, endsAt: block.endsAt,
    scope: block.staffId ? "STAFF" as const : block.businessId ? "BUSINESS" as const : "SOLE_PROVIDER" as const }));
  const workingIntervals = availabilityIntervalsForRange(weeklyAvailability, range.from, range.to);
  return { timeZone: provider.timeZone, active, inheritsBusinessSchedule, weeklyAvailability,
    workingIntervals, effectiveIntervals: subtractTimeOff(workingIntervals, timeOff), timeOff };
}
