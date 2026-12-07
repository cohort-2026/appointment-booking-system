import { MIN_RECOVERY_MINUTES } from "./booking-buffer.js";
import { DAY_MS, parseBookingDate } from "./time.js";

export interface ServicePayload {
  name?: string;
  description?: string | null;
  durationMinutes?: number;
  bufferAfterMinutes?: number;
  expectedPrice?: number | null;
  active?: boolean;
}

export interface AvailabilityRulePayload {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  active: boolean;
}

type ValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

const SERVICE_FIELDS = new Set([
  "name",
  "description",
  "durationMinutes",
  "bufferAfterMinutes",
  "expectedPrice",
  "active",
]);

export function parseServicePayload(
  input: unknown,
  partial = false,
): ValidationResult<ServicePayload> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "A service object is required" };
  }

  const body = input as Record<string, unknown>;
  const unknownFields = Object.keys(body).filter((field) => !SERVICE_FIELDS.has(field));
  if (unknownFields.length > 0) {
    return { ok: false, error: `Unsupported service field: ${unknownFields[0]}` };
  }

  if (!partial && (!Object.hasOwn(body, "name") || !Object.hasOwn(body, "durationMinutes"))) {
    return { ok: false, error: "Service name and duration are required" };
  }
  if (partial && Object.keys(body).length === 0) {
    return { ok: false, error: "At least one service field must be provided" };
  }

  const data: ServicePayload = {};
  if (Object.hasOwn(body, "name")) {
    if (typeof body.name !== "string" || body.name.trim().length === 0 || body.name.trim().length > 100) {
      return { ok: false, error: "Service name must contain 1 to 100 characters" };
    }
    data.name = body.name.trim();
  }

  if (Object.hasOwn(body, "description")) {
    if (body.description !== null && (typeof body.description !== "string" || body.description.trim().length > 1000)) {
      return { ok: false, error: "Service description must be 1000 characters or fewer" };
    }
    data.description = typeof body.description === "string" ? body.description.trim() || null : null;
  }

  if (Object.hasOwn(body, "durationMinutes")) {
    if (!Number.isInteger(body.durationMinutes) || (body.durationMinutes as number) < 1 || (body.durationMinutes as number) > 1440) {
      return { ok: false, error: "Service duration must be a whole number between 1 and 1440 minutes" };
    }
    data.durationMinutes = body.durationMinutes as number;
  }

  if (Object.hasOwn(body, "bufferAfterMinutes")) {
    if (!Number.isInteger(body.bufferAfterMinutes) || (body.bufferAfterMinutes as number) < MIN_RECOVERY_MINUTES || (body.bufferAfterMinutes as number) > 1440) {
      return { ok: false, error: `Cleanup must be a whole number between ${MIN_RECOVERY_MINUTES} and 1440 minutes` };
    }
    data.bufferAfterMinutes = body.bufferAfterMinutes as number;
  }

  if (Object.hasOwn(body, "expectedPrice")) {
    if (body.expectedPrice === null) {
      data.expectedPrice = null;
    } else {
      const expectedPrice = typeof body.expectedPrice === "number" || typeof body.expectedPrice === "string"
        ? Number(body.expectedPrice)
        : Number.NaN;
      if (!Number.isFinite(expectedPrice) || expectedPrice < 0) {
        return { ok: false, error: "Expected price must be a non-negative number or null" };
      }
      data.expectedPrice = expectedPrice;
    }
  }

  if (Object.hasOwn(body, "active")) {
    if (typeof body.active !== "boolean") {
      return { ok: false, error: "Service active must be a boolean" };
    }
    data.active = body.active;
  }

  return { ok: true, data };
}

export function parseAvailabilityRules(input: unknown): ValidationResult<AvailabilityRulePayload[]> {
  if (!Array.isArray(input)) {
    return { ok: false, error: "Availability must be an array of weekly rules" };
  }

  const rules: AvailabilityRulePayload[] = [];
  const byDay = new Map<number, Array<{ start: number; end: number }>>();

  for (const [index, rawRule] of input.entries()) {
    if (!rawRule || typeof rawRule !== "object" || Array.isArray(rawRule)) {
      return { ok: false, error: `Availability rule ${index + 1} must be an object` };
    }

    const rule = rawRule as Record<string, unknown>;
    const allowedFields = new Set(["dayOfWeek", "startTime", "endTime", "active"]);
    if (Object.keys(rule).some((field) => !allowedFields.has(field))) {
      return { ok: false, error: `Availability rule ${index + 1} contains an unsupported field` };
    }
    if (!Number.isInteger(rule.dayOfWeek) || (rule.dayOfWeek as number) < 0 || (rule.dayOfWeek as number) > 6) {
      return { ok: false, error: `Availability rule ${index + 1} dayOfWeek must be between 0 and 6` };
    }
    if (typeof rule.startTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.startTime)) {
      return { ok: false, error: `Availability rule ${index + 1} startTime must use HH:mm format` };
    }
    if (typeof rule.endTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.endTime)) {
      return { ok: false, error: `Availability rule ${index + 1} endTime must use HH:mm format` };
    }
    if (rule.active !== undefined && typeof rule.active !== "boolean") {
      return { ok: false, error: `Availability rule ${index + 1} active must be a boolean` };
    }

    const start = Number(rule.startTime.slice(0, 2)) * 60 + Number(rule.startTime.slice(3));
    const end = Number(rule.endTime.slice(0, 2)) * 60 + Number(rule.endTime.slice(3));
    if (start >= end) {
      return { ok: false, error: `Availability rule ${index + 1} must end after it starts` };
    }

    const dayOfWeek = rule.dayOfWeek as number;
    const dayRules = byDay.get(dayOfWeek) ?? [];
    if (dayRules.some((existing) => start < existing.end && end > existing.start)) {
      return { ok: false, error: `Availability rules for day ${dayOfWeek} cannot overlap` };
    }
    dayRules.push({ start, end });
    byDay.set(dayOfWeek, dayRules);
    rules.push({
      dayOfWeek,
      startTime: rule.startTime,
      endTime: rule.endTime,
      active: rule.active ?? true,
    });
  }

  return { ok: true, data: rules };
}

export interface StaffAvailabilityPayload {
  inheritsBusinessHours: boolean;
  availability: AvailabilityRulePayload[];
}

/** Preserve the existing availability array, adding explicit inheritance. */
export function parseStaffAvailabilityPayload(input: unknown): ValidationResult<StaffAvailabilityPayload> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "An availability object is required" };
  const body = input as Record<string, unknown>;
  if (Object.keys(body).some(key => key !== "availability" && key !== "inheritsBusinessSchedule")) {
    return { ok: false, error: "Unsupported staff availability field" };
  }
  // Existing staff UI uses an unflagged empty array for "Use business hours".
  // New clients send the flag to distinguish this from explicitly closed hours.
  const inherits = body.inheritsBusinessSchedule === undefined
    ? Array.isArray(body.availability) && body.availability.length === 0
    : body.inheritsBusinessSchedule;
  if (typeof inherits !== "boolean") return { ok: false, error: "inheritsBusinessSchedule must be a boolean" };
  const parsed = parseAvailabilityRules(inherits && body.availability === undefined ? [] : body.availability);
  if (!parsed.ok) return parsed;
  if (inherits && parsed.data.length !== 0) return { ok: false, error: "Inherited hours cannot include an explicit schedule" };
  return { ok: true, data: { inheritsBusinessHours: inherits, availability: parsed.data } };
}

export interface StaffManagementPayload {
  title?: string | null;
  active?: boolean;
}

export function parseStaffManagementPayload(input: unknown): ValidationResult<StaffManagementPayload> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "A staff object is required" };
  const body = input as Record<string, unknown>;
  const fields = Object.keys(body);
  if (!fields.length || fields.some(key => key !== "title" && key !== "active")) {
    return { ok: false, error: "Provide title and/or active only" };
  }
  const data: StaffManagementPayload = {};
  if (Object.hasOwn(body, "title")) {
    if (body.title !== null && (typeof body.title !== "string" || body.title.trim().length > 80)) {
      return { ok: false, error: "Staff title must be at most 80 characters or null" };
    }
    data.title = typeof body.title === "string" ? body.title.trim() || null : null;
  }
  if (Object.hasOwn(body, "active")) {
    if (typeof body.active !== "boolean") return { ok: false, error: "Staff active must be a boolean" };
    data.active = body.active;
  }
  return { ok: true, data };
}

/** Bounded, unique identifiers; ownership is checked by the domain service. */
export function parseAssignmentIds(input: unknown): ValidationResult<string[]> {
  if (!Array.isArray(input) || input.length > 100 || input.some(id =>
    typeof id !== "string" || !id.trim() || id.trim().length > 100)) {
    return { ok: false, error: "Assignments must be an array of at most 100 nonempty IDs" };
  }
  const ids = input.map(id => (id as string).trim());
  if (new Set(ids).size !== ids.length) return { ok: false, error: "Assignment IDs must be unique" };
  return { ok: true, data: ids };
}

export function parseStaffServicesPayload(input: unknown): ValidationResult<string[]> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => key !== "serviceIds")) {
    return { ok: false, error: "Provide serviceIds only" };
  }
  return parseAssignmentIds((input as Record<string, unknown>).serviceIds);
}

export const MAX_SCHEDULE_RANGE_DAYS = 366;
export interface ScheduleRange { from: Date; to: Date }
export interface TimeOffPayload { startsAt: Date; endsAt: Date; reason: string | null }

/** Require a real calendar date, seconds and an explicit timezone; never roll dates over. */
export function parseScheduleInstant(input: unknown): Date | null {
  if (typeof input !== "string") return null;
  const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/i.exec(input);
  if (!match || !parseBookingDate(match[1]!)) return null;
  const date = new Date(input);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function validScheduleRange(from: Date, to: Date): boolean {
  return Number.isFinite(from.getTime()) && Number.isFinite(to.getTime()) &&
    to > from && +to - +from <= MAX_SCHEDULE_RANGE_DAYS * DAY_MS;
}

export function parseTimeOffPayload(input: unknown): ValidationResult<TimeOffPayload> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "A time-off object is required" };
  const body = input as Record<string, unknown>;
  if (Object.keys(body).some(key => !["startsAt", "endsAt", "reason"].includes(key))) {
    return { ok: false, error: "Provide startsAt, endsAt and optional reason only" };
  }
  const startsAt = parseScheduleInstant(body.startsAt), endsAt = parseScheduleInstant(body.endsAt);
  if (!startsAt || !endsAt || !validScheduleRange(startsAt, endsAt)) {
    return { ok: false, error: "Use offset timestamps with seconds; time off must end after it starts and span at most 366 days" };
  }
  if (body.reason !== undefined && body.reason !== null &&
      (typeof body.reason !== "string" || body.reason.trim().length > 500)) {
    return { ok: false, error: "Reason must be text of at most 500 characters or null" };
  }
  return { ok: true, data: { startsAt, endsAt, reason: typeof body.reason === "string" ? body.reason.trim() || null : null } };
}

export function parseTimeOffRange(input: unknown): ValidationResult<ScheduleRange> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Provide from and to" };
  const query = input as Record<string, unknown>;
  if (Object.keys(query).some(key => key !== "from" && key !== "to")) return { ok: false, error: "Provide from and to only" };
  const from = parseScheduleInstant(query.from), to = parseScheduleInstant(query.to);
  if (!from || !to || !validScheduleRange(from, to)) {
    return { ok: false, error: "Use offset timestamps with seconds; range must end after it starts and span at most 366 days" };
  }
  return { ok: true, data: { from, to } };
}

export const MAX_CALENDAR_RANGE_DAYS = 62;
export interface CalendarQuery extends ScheduleRange { staffId?: string }

export function parseCalendarQuery(input: unknown, allowStaff = false): ValidationResult<CalendarQuery> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Provide from and to" };
  const query = input as Record<string, unknown>;
  if (Object.keys(query).some(key => key !== "from" && key !== "to" && !(allowStaff && key === "staffId"))) {
    return { ok: false, error: "Unsupported calendar query field" };
  }
  const parsed = parseTimeOffRange({ from: query.from, to: query.to });
  if (!parsed.ok) return parsed;
  if (+parsed.data.to - +parsed.data.from > MAX_CALENDAR_RANGE_DAYS * DAY_MS) {
    return { ok: false, error: "Calendar ranges must span at most 62 days" };
  }
  if (query.staffId !== undefined &&
      (typeof query.staffId !== "string" || !query.staffId.trim() || query.staffId.length > 100)) {
    return { ok: false, error: "Choose one valid staff ID" };
  }
  return { ok: true, data: { ...parsed.data,
    ...(typeof query.staffId === "string" ? { staffId: query.staffId.trim() } : {}) } };
}

export interface OwnerMovePayload {
  startsAt: Date;
  expectedRescheduleCount: number;
  notifyCustomer: boolean;
  staffId?: string;
}
export interface OwnerMoveQuery { date: string; staffId?: string }

export function parseOwnerMovePayload(input: unknown, allowStaff: boolean): ValidationResult<OwnerMovePayload> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "An appointment move object is required" };
  const body = input as Record<string, unknown>;
  if (Object.keys(body).some(key => !["startsAt", "expectedRescheduleCount", "notifyCustomer", ...(allowStaff ? ["staffId"] : [])].includes(key))) {
    return { ok: false, error: "Unsupported appointment move field" };
  }
  const startsAt = parseScheduleInstant(body.startsAt);
  if (!startsAt) return { ok: false, error: "Choose a real appointment timestamp with seconds and an offset" };
  if (!Number.isInteger(body.expectedRescheduleCount) || (body.expectedRescheduleCount as number) < 0 ||
      (body.expectedRescheduleCount as number) > 2_147_483_647) {
    return { ok: false, error: "Send expectedRescheduleCount from the latest appointment response" };
  }
  if (body.notifyCustomer !== undefined && typeof body.notifyCustomer !== "boolean") return { ok: false, error: "notifyCustomer must be a boolean" };
  if (body.staffId !== undefined && (typeof body.staffId !== "string" || !body.staffId.trim() || body.staffId.length > 100)) {
    return { ok: false, error: "Choose a valid staff ID" };
  }
  return { ok: true, data: { startsAt, expectedRescheduleCount: body.expectedRescheduleCount as number,
    notifyCustomer: body.notifyCustomer !== false, ...(typeof body.staffId === "string" ? { staffId: body.staffId.trim() } : {}) } };
}

export function parseOwnerMoveQuery(input: unknown, allowStaff: boolean): ValidationResult<OwnerMoveQuery> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Choose a date" };
  const query = input as Record<string, unknown>;
  if (Object.keys(query).some(key => key !== "date" && !(allowStaff && key === "staffId"))) return { ok: false, error: "Unsupported replacement-options field" };
  if (typeof query.date !== "string" || !parseBookingDate(query.date)) return { ok: false, error: "Choose a real date in YYYY-MM-DD format" };
  if (query.staffId !== undefined && (typeof query.staffId !== "string" || !query.staffId.trim() || query.staffId.length > 100)) {
    return { ok: false, error: "Choose one valid staff ID" };
  }
  return { ok: true, data: { date: query.date, ...(typeof query.staffId === "string" ? { staffId: query.staffId.trim() } : {}) } };
}
