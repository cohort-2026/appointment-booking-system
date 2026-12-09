import { useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import toast from "react-hot-toast";
import { ApiError, apiFetch } from "../../services/api";
import type { BookingSlot } from "../../services/bookings";
import AppointmentDialog from "./AppointmentDialog";
import { Link } from "react-router-dom";
import { CalendarDays } from "lucide-react";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";

type CalStaff = { id: string; name: string; title: string | null; active: boolean };
type Block = { startsAt: string; endsAt: string; staffId: string | null };
type CalTimeOff = { id: string; startsAt: string; endsAt: string; staffId: string | null; reason?: string | null };

type CalAppointment = {
  id: string;
  staffId: string;
  startsAt: string;
  endsAt: string;
  occupiedUntil: string;
  blocksAvailability: boolean;
  status: string;
  customerName: string;
  serviceName: string;
  rescheduleCount: number;
  canReschedule: boolean;
  rescheduleBlockReason: string | null;
  customerNotes: string | null;
  clientNotes: string[];
};

type CalendarResponse = {
  success: boolean;
  timeZone: string;
  staff: CalStaff[];
  appointments: Record<string, unknown>[];
  workingIntervals: Block[];
  timeOff: CalTimeOff[];
};

type OptionsResponse = { success: boolean; slots: BookingSlot[]; unavailableReason?: string | null };

type Column = {
  key: string;
  label: string;
  sub: string;
  staffId: string;
  staffName: string;
  date: string;
  highlight: boolean;
};

type Pending = {
  appt: CalAppointment;
  col: Column;
  slotIso: string | null;
  state: "checking" | "confirm" | "saving" | "error";
  error: string | null;
  stale: boolean;
  notify: boolean;
};

// The backend only supports Johannesburg time for now (SAST, UTC+2, no daylight saving).
const BUSINESS_TZ = "Africa/Johannesburg";
const PX_PER_MIN = 1.2;
const MIN_BLOCK_PX = 20;
const SNAP_TOLERANCE_MS = 15 * 60_000;
const SAME_SPOT_MS = 8 * 60_000;
const MOVABLE_STATUSES = ["CONFIRMED", "RESCHEDULED"];

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

// Field names come from the calendar endpoint's appointment summary.
const normalizeAppointment = (raw: Record<string, unknown>): CalAppointment => {
  const startsAt = str(raw.scheduledStart) || str(raw.startsAt) || str(raw.start);
  let endsAt = str(raw.scheduledEnd) || str(raw.endsAt) || str(raw.end);
  const service = obj(raw.service);
  const customer = obj(raw.customer ?? raw.client);
  const duration = Number(raw.durationMinutes ?? service.durationMinutes ?? 0);
  if (!endsAt && startsAt && duration > 0) {
    endsAt = new Date(+new Date(startsAt) + duration * 60_000).toISOString();
  }
  const customerName =
    str(raw.customerName) ||
    str(raw.clientName) ||
    str(customer.name) ||
    [str(customer.firstName), str(customer.lastName)].filter(Boolean).join(" ") ||
    "Customer";
  return {
    id: str(raw.id),
    staffId: str(raw.staffId) || str(obj(raw.staff).id),
    startsAt,
    endsAt: endsAt || startsAt,
    occupiedUntil: str(raw.occupiedUntil) || endsAt || startsAt,
    blocksAvailability: raw.blocksAvailability === true,
    status: str(raw.status).toUpperCase(),
    customerName,
    serviceName: str(raw.serviceName) || str(service.name) || "Appointment",
    rescheduleCount: Number(raw.rescheduleCount ?? 0) || 0,
    canReschedule: raw.canReschedule === true,
    rescheduleBlockReason: str(raw.rescheduleBlockReason) || null,
    customerNotes: str(raw.customerNotes) || null,
    clientNotes: Array.isArray(raw.clientNotes) ? raw.clientNotes.filter((note): note is string => typeof note === "string") : [],
  };
};

const STATUS_STYLES: Record<string, string> = {
  CONFIRMED: "border-sky-300 bg-sky-100 text-sky-900",
  RESCHEDULED: "border-violet-300 bg-violet-100 text-violet-900",
  COMPLETED: "border-emerald-300 bg-emerald-100 text-emerald-900",
  NO_SHOW: "border-red-300 bg-red-100 text-red-900",
};
const statusStyle = (status: string) => STATUS_STYLES[status] ?? "border-slate-300 bg-slate-100 text-slate-800";

const todayIn = (tz: string): string => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());

const addDays = (date: string, n: number): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Monday of the week containing the date.
const weekStart = (date: string): string => {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7));
};

// "2026-12-10" + zone -> "2026-12-10T00:00:00+02:00"
const dayStartIso = (date: string, timeZone: string): string => {
  const probe = new Date(`${date}T00:00:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(probe);
  const raw = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-]\d{2}):?(\d{2})?/.exec(raw);
  return `${date}T00:00:00${m ? `${m[1]}:${m[2] ?? "00"}` : "+00:00"}`;
};

const timeLabel = (iso: string, timeZone: string): string =>
  new Date(iso).toLocaleTimeString("en-ZA", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const whenLabel = (iso: string, timeZone: string): string =>
  new Date(iso).toLocaleString("en-ZA", { timeZone, dateStyle: "medium", timeStyle: "short" });

const hourLabel = (h: number): string => `${String(h).padStart(2, "0")}:00`;

const messageFrom = (err: unknown): string =>
  err instanceof Error && err.message ? err.message : "Something went wrong. Please try again.";

const dayLabel = (date: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-ZA", { ...options, timeZone: "UTC" });

export default function BusinessCalendar({ onChanged, role = "business" }: { onChanged?: () => void; role?: "business" | "staff" }) {
  const [view, setView] = useState<"DAY" | "WEEK">("DAY");
  const [date, setDate] = useState(() => todayIn(BUSINESS_TZ));
  const [weekStaffId, setWeekStaffId] = useState<string | null>(null);
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [staffList, setStaffList] = useState<CalStaff[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selected, setSelected] = useState<CalAppointment | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const dragRef = useRef<{ appt: CalAppointment; grabOffsetPx: number } | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPending((p) => (p && p.state !== "saving" ? null : p));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (view === "WEEK" && !weekStaffId) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const first = view === "WEEK" ? weekStart(date) : date;
        const last = addDays(first, view === "WEEK" ? 7 : 1);
        const from = dayStartIso(first, BUSINESS_TZ);
        const to = dayStartIso(last, BUSINESS_TZ);
        const staffQuery = role === "business" && view === "WEEK" ? `&staffId=${encodeURIComponent(weekStaffId ?? "")}` : "";
        const res = await apiFetch<CalendarResponse>(
          `/${role}/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${staffQuery}`
        );
        if (!cancelled) {
          setData(res);
          if (view === "DAY") setStaffList(res.staff ?? []);
        }
      } catch (err) {
        console.error("Calendar fetch error:", err);
        if (!cancelled) setError(messageFrom(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [view, date, weekStaffId, reloadKey, role]);

  const timeZone = data?.timeZone ?? BUSINESS_TZ;
  const today = todayIn(timeZone);
  const staff = data?.staff ?? [];
  const allStaff = [...staff, ...staffList];
  const appointments = (data?.appointments ?? []).map(normalizeAppointment).filter((a) => a.startsAt);

  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart(date), i));
  const weekStaffName = allStaff.find((s) => s.id === weekStaffId)?.name ?? "";

  const columns: Column[] =
    view === "DAY"
      ? staff.map((m) => ({
          key: m.id,
          label: m.name,
          sub: `${m.title ?? "Staff"}${m.active ? "" : " • Inactive"}`,
          staffId: m.id,
          staffName: m.name,
          date,
          highlight: false,
        }))
      : weekDays.map((d) => ({
          key: d,
          label: dayLabel(d, { weekday: "short" }),
          sub: dayLabel(d, { day: "numeric", month: "short" }),
          staffId: weekStaffId ?? "",
          staffName: weekStaffName,
          date: d,
          highlight: d === today,
        }));

  const built = columns.map((col) => {
    const colStart = +new Date(dayStartIso(col.date, BUSINESS_TZ));
    const colEnd = colStart + 86_400_000;
    const clamp = (m: number) => Math.min(1440, Math.max(0, m));
    const span = (startsAt: string, endsAt: string) => ({
      s: clamp((+new Date(startsAt) - colStart) / 60_000),
      e: clamp((+new Date(endsAt) - colStart) / 60_000),
    });
    const working = (data?.workingIntervals ?? [])
      .filter((b) => b.staffId === col.staffId)
      .map((b) => span(b.startsAt, b.endsAt))
      .filter((x) => x.e > x.s);
    const off = (data?.timeOff ?? [])
      .filter((t) => t.staffId === null || t.staffId === col.staffId)
      .map((t) => ({ id: t.id, reason: t.reason, ...span(t.startsAt, t.endsAt) }))
      .filter((x) => x.e > x.s);
    const appts = appointments
      .filter(
        (a) =>
          a.staffId === col.staffId &&
          a.status !== "CANCELLED" &&
          +new Date(a.startsAt) >= colStart &&
          +new Date(a.startsAt) < colEnd
      )
      .map((a) => ({
        a, ...span(a.startsAt, a.endsAt),
        recovery: a.blocksAvailability ? span(a.endsAt, a.occupiedUntil) : null,
      }));
    return { col, colStart, working, off, appts };
  });

  // Visible hours: working hours, widened to fit any appointment.
  let startMin = 8 * 60;
  let endMin = 18 * 60;
  const spans = built
    .flatMap((b) => [...b.working, ...b.appts, ...b.appts.flatMap((x) => x.recovery ? [x.recovery] : [])]
      .map((x) => [x.s, x.e] as const))
    .filter(([s, e]) => e > s);
  if (spans.length) {
    startMin = Math.min(...spans.map(([s]) => s));
    endMin = Math.max(...spans.map(([, e]) => e));
  }
  startMin = Math.max(0, Math.floor(startMin / 60) * 60);
  endMin = Math.min(1440, Math.ceil(endMin / 60) * 60);
  if (endMin <= startMin) endMin = Math.min(1440, startMin + 60);

  const totalHeight = (endMin - startMin) * PX_PER_MIN;
  const hours: number[] = [];
  for (let h = startMin / 60; h < endMin / 60; h++) hours.push(h);

  const place = (s: number, e: number) => ({
    top: (s - startMin) * PX_PER_MIN,
    height: Math.max((e - s) * PX_PER_MIN, MIN_BLOCK_PX),
  });

  const switchView = (next: "DAY" | "WEEK") => {
    if (next === view) return;
    if (next === "WEEK") {
      const first = staffList.find((s) => s.active)?.id ?? staffList[0]?.id;
      const chosen = weekStaffId ?? first;
      if (!chosen) return;
      setWeekStaffId(chosen);
    }
    setData(null);
    setView(next);
  };

  const step = view === "WEEK" ? 7 : 1;

  const heading =
    view === "DAY"
      ? dayLabel(date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
      : `${dayLabel(weekDays[0], { day: "numeric", month: "short" })} – ${dayLabel(weekDays[6], {
          day: "numeric",
          month: "short",
          year: "numeric",
        })}`;

  const handleDrop = async (col: Column, colStart: number, e: DragEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || pending || role !== "business") return;

    const rect = e.currentTarget.getBoundingClientRect();
    const topPx = e.clientY - rect.top - drag.grabOffsetPx;
    const targetMs = colStart + (startMin + topPx / PX_PER_MIN) * 60_000;
    const appt = drag.appt;

    // Dropped back where it already is: nothing to do.
    if (col.staffId === appt.staffId && Math.abs(targetMs - +new Date(appt.startsAt)) < SAME_SPOT_MS) return;

    setPending({ appt, col, slotIso: null, state: "checking", error: null, stale: false, notify: true });
    try {
      const targetDate = new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TZ }).format(new Date(targetMs));
      const res = await apiFetch<OptionsResponse>(
        `/business/appointments/${appt.id}/reschedule-options?date=${encodeURIComponent(targetDate)}&staffId=${encodeURIComponent(col.staffId)}`
      );
      const slots = (res.slots ?? []).filter((candidate) => candidate.status === "AVAILABLE").map((candidate) => candidate.startsAt);
      let best: string | null = null;
      let bestDiff = Infinity;
      for (const iso of slots) {
        const diff = Math.abs(+new Date(iso) - targetMs);
        if (diff < bestDiff) {
          best = iso;
          bestDiff = diff;
        }
      }
      if (!best || bestDiff > SNAP_TOLERANCE_MS) {
        setPending((p) =>
          p && {
            ...p,
            state: "error",
            error: res.unavailableReason ?? "There is no free time near that spot. Try another time.",
          }
        );
        return;
      }
      const chosen = best;
      setPending((p) => p && { ...p, slotIso: chosen, state: "confirm" });
    } catch (err) {
      setPending((p) => p && { ...p, state: "error", error: messageFrom(err) });
    }
  };

  const refreshAfterChange = () => {
    setReloadKey((k) => k + 1);
    onChanged?.();
  };

  const confirmMove = async () => {
    if (!pending || !pending.slotIso) return;
    const { appt, col, slotIso, notify } = pending;
    setPending((p) => p && { ...p, state: "saving", error: null });
    try {
      const res = await apiFetch<{ success: boolean; changed: boolean }>(
        `/business/appointments/${appt.id}/reschedule`,
        {
          method: "PATCH",
          body: JSON.stringify({
            startsAt: slotIso,
            expectedRescheduleCount: appt.rescheduleCount,
            notifyCustomer: notify,
            staffId: col.staffId,
          }),
        }
      );
      toast.success(res.changed ? "Appointment moved." : "That is already the current time.");
      setPending(null);
      refreshAfterChange();
    } catch (err) {
      const isStale = err instanceof ApiError && err.status === 409;
      setPending((p) => p && { ...p, state: "confirm", error: messageFrom(err), stale: isStale });
    }
  };

  const buttonBase = "rounded-xl px-4 py-2 text-sm font-semibold transition disabled:opacity-50";
  const secondary = `${buttonBase} border border-slate-200 text-slate-700 hover:bg-slate-50`;
  const primary = `${buttonBase} bg-linear-to-b from-(--primary-gradient-from) to-(--primary-gradient-to) text-primary-foreground hover:brightness-95`;
  const navBtn = "rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50";

  return (
    <section aria-label="Business calendar" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">{heading}</h2>
          <p className="text-xs text-slate-500">Times shown in {timeZone}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-1" role="group" aria-label="Calendar view">
            {(["DAY", "WEEK"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => switchView(v)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  view === v ? "bg-white text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {v === "DAY" ? "Day" : "Week"}
              </button>
            ))}
          </div>

          {role === "business" && view === "WEEK" && (
            <select
              aria-label="Staff member"
              value={weekStaffId ?? ""}
              onChange={(e) => {
                setData(null);
                setWeekStaffId(e.target.value);
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9]"
            >
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}

          <button type="button" onClick={() => setDate((d) => addDays(d, -step))} aria-label="Previous" className={navBtn}>
            ←
          </button>
          <button type="button" onClick={() => setDate(todayIn(timeZone))} className={`${navBtn} text-xs`}>
            Today
          </button>
          <button type="button" onClick={() => setDate((d) => addDays(d, step))} aria-label="Next" className={navBtn}>
            →
          </button>
          <input
            type="date"
            aria-label="Go to date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9]"
          />
        </div>
      </div>

      <p className="mb-3 text-xs text-slate-500">
        {role === "staff" ? "Your own diary in SAST. Select an appointment to view it or reschedule." : "Drag an appointment to a new time to move it, or select it to reschedule."}
      </p>
      {!loading && !error && data && appointments.length === 0 && <div className="mb-4 rounded-xl border border-border bg-card">
        <EmptyState icon={CalendarDays} title={`No appointments this ${view === "DAY" ? "day" : "week"}`}
          description="Your working hours and time off are shown below."
          action={role === "business" ? <Button asChild variant="outline"><Link to="/dashboard/business/profile">Share your booking link</Link></Button> : undefined} />
      </div>}

      {error ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-5 text-sm text-red-800">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="mt-3 rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      ) : loading && !data ? (
        <div className="h-64 animate-pulse rounded-xl bg-slate-100" aria-label="Loading calendar" />
      ) : columns.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">
          No staff yet. Invite a team member to see their calendar here.
        </p>
      ) : (
        <div className={`overflow-x-auto ${loading ? "opacity-60" : ""}`}>
          <div
            className="grid min-w-max"
            style={{
              gridTemplateColumns: `56px repeat(${columns.length}, minmax(${view === "WEEK" ? 130 : 170}px, 1fr))`,
            }}
          >
            {/* Header row */}
            <div className="sticky left-0 z-20 border-b border-slate-200 bg-white" />
            {columns.map((col) => (
              <div key={col.key} className="border-b border-l border-slate-200 bg-white px-3 py-2">
                <p className={`truncate text-sm font-semibold ${col.highlight ? "text-sky-700" : "text-slate-900"}`}>
                  {col.label}
                </p>
                <p className="truncate text-xs text-slate-500">{col.sub}</p>
              </div>
            ))}

            {/* Time gutter */}
            <div className="sticky left-0 z-10 bg-white" style={{ height: totalHeight }}>
              {hours.map((h) => (
                <div
                  key={h}
                  className="relative border-t border-slate-100 pr-2 text-right text-[10px] font-medium text-slate-400"
                  style={{ height: 60 * PX_PER_MIN }}
                >
                  <span className="relative -top-2 bg-white px-0.5">{hourLabel(h)}</span>
                </div>
              ))}
            </div>

            {/* Columns */}
            {built.map(({ col, colStart, working, off, appts }) => {
              const nowMin = (nowMs - colStart) / 60_000;
              const showNow = col.date === today && nowMin >= startMin && nowMin <= endMin;
              const ghost =
                pending && pending.slotIso && pending.col.key === col.key && pending.state !== "error" && pending.state !== "checking"
                  ? (() => {
                      const s = (+new Date(pending.slotIso) - colStart) / 60_000;
                      const len = (+new Date(pending.appt.endsAt) - +new Date(pending.appt.startsAt)) / 60_000;
                      return place(s, s + Math.max(len, 15));
                    })()
                  : null;

              return (
                <div
                  key={col.key}
                  className="relative border-l border-slate-200 bg-slate-100"
                  style={{ height: totalHeight }}
                  onDragOver={(e) => {
                    if (dragRef.current) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleDrop(col, colStart, e);
                  }}
                >
                  {/* Working hours (white) over a grey "unavailable" background */}
                  {working.map((b, i) => {
                    const { top } = place(b.s, b.e);
                    return (
                      <div
                        key={`w-${i}`}
                        className="pointer-events-none absolute inset-x-0 bg-white"
                        style={{ top, height: (b.e - b.s) * PX_PER_MIN }}
                      />
                    );
                  })}

                  {/* Hour lines */}
                  {hours.map((h) => (
                    <div
                      key={h}
                      className="pointer-events-none absolute inset-x-0 border-t border-slate-200/70"
                      style={{ top: (h * 60 - startMin) * PX_PER_MIN }}
                    />
                  ))}

                  {/* Time off */}
                  {off.map((t) => {
                    const { top, height } = place(t.s, t.e);
                    return (
                      <div
                        key={`o-${t.id}`}
                        className="pointer-events-none absolute inset-x-0 overflow-hidden border-y border-amber-300 bg-amber-100/80 px-2 py-1 text-[10px] font-semibold text-amber-900"
                        style={{ top, height }}
                        title={t.reason ?? "Time off"}
                      >
                        Time off{t.reason ? ` • ${t.reason}` : ""}
                      </div>
                    );
                  })}

                  {/* Recovery is occupied time, separate from the service itself. */}
                  {appts.map(({ a, recovery }) => recovery && recovery.e > recovery.s ? (
                    <div
                      key={`unavailable-${a.id}`}
                      role="img"
                      aria-label={`Unavailable, ${timeLabel(a.endsAt, timeZone)} to ${timeLabel(a.occupiedUntil, timeZone)}`}
                      title={`Unavailable, ${timeLabel(a.endsAt, timeZone)} to ${timeLabel(a.occupiedUntil, timeZone)}`}
                      className="pointer-events-none absolute inset-x-1 border-y border-slate-300 bg-slate-200/90"
                      style={{ top: (recovery.s - startMin) * PX_PER_MIN, height: (recovery.e - recovery.s) * PX_PER_MIN }}
                    />
                  ) : null)}

                  {/* Appointments */}
                  {appts.map(({ a, s, e }) => {
                    const { top, height } = place(s, e);
                    const movable = role === "business" && a.canReschedule && MOVABLE_STATUSES.includes(a.status)
                      && +new Date(a.startsAt) > nowMs && !loading;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        draggable={movable}
                        disabled={loading}
                        onDragStart={(ev) => {
                          if (!movable) { ev.preventDefault(); return; }
                          const rect = ev.currentTarget.getBoundingClientRect();
                          dragRef.current = { appt: a, grabOffsetPx: ev.clientY - rect.top };
                          ev.dataTransfer.effectAllowed = "move";
                          ev.dataTransfer.setData("text/plain", a.id);
                        }}
                        onDragEnd={() => {
                          dragRef.current = null;
                        }}
                        onClick={() => setSelected(a)}
                        aria-label={`${a.serviceName} for ${a.customerName}, ${timeLabel(a.startsAt, timeZone)} to ${timeLabel(a.endsAt, timeZone)}, ${a.status.toLowerCase()}`}
                        className={`absolute inset-x-1 overflow-hidden rounded-md border px-2 py-1 text-left text-[11px] leading-tight shadow-sm transition hover:brightness-95 ${
                          movable ? "cursor-grab active:cursor-grabbing" : ""
                        } ${statusStyle(a.status)}`}
                        style={{ top, height }}
                      >
                        <span className="block truncate font-semibold">{a.customerName}</span>
                        <span className="block truncate">{a.serviceName}</span>
                        <span className="block truncate opacity-80">
                          {timeLabel(a.startsAt, timeZone)} – {timeLabel(a.endsAt, timeZone)}
                        </span>
                      </button>
                    );
                  })}

                  {/* Preview of a pending move */}
                  {ghost && (
                    <div
                      className="pointer-events-none absolute inset-x-1 z-10 rounded-md border-2 border-dashed border-sky-500 bg-sky-200/60 px-2 py-1 text-[11px] font-semibold text-sky-900"
                      style={{ top: ghost.top, height: ghost.height }}
                    >
                      New time
                    </div>
                  )}

                  {/* Current time */}
                  {showNow && (
                    <div
                      className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-red-500"
                      style={{ top: (nowMin - startMin) * PX_PER_MIN }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {selected && (
        <AppointmentDialog
          role={role}
          appointment={selected}
          staffName={allStaff.find((m) => m.id === selected.staffId)?.name ?? ""}
          onClose={() => setSelected(null)}
          onChanged={refreshAfterChange}
        />
      )}

      {pending && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => pending.state !== "saving" && setPending(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="move-title"
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="move-title" className="text-lg font-bold text-slate-900">
              Move appointment
            </h3>
            <p className="text-xs text-slate-500">
              {pending.appt.customerName} • {pending.appt.serviceName}
            </p>

            {pending.state === "checking" && <p className="mt-4 text-sm text-slate-600">Checking availability…</p>}

            {pending.state === "error" && (
              <>
                <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  {pending.error}
                </div>
                <div className="mt-6 flex justify-end">
                  <button type="button" onClick={() => setPending(null)} className={secondary}>
                    Close
                  </button>
                </div>
              </>
            )}

            {(pending.state === "confirm" || pending.state === "saving") && pending.slotIso && (
              <>
                <div className="mt-4 space-y-1 rounded-xl bg-slate-50 p-3 text-sm">
                  <p>
                    <span className="text-slate-500">From:</span>{" "}
                    <span className="font-semibold">{whenLabel(pending.appt.startsAt, timeZone)}</span>
                    {allStaff.find((m) => m.id === pending.appt.staffId)
                      ? ` with ${allStaff.find((m) => m.id === pending.appt.staffId)?.name}`
                      : ""}
                  </p>
                  <p>
                    <span className="text-slate-500">To:</span>{" "}
                    <span className="font-semibold">{whenLabel(pending.slotIso, timeZone)}</span>
                    {pending.col.staffName ? ` with ${pending.col.staffName}` : ""}
                  </p>
                </div>

                <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    checked={pending.notify}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setPending((p) => p && { ...p, notify: checked });
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-[#0EA5E9] focus:ring-[#0EA5E9]"
                  />
                  Email the customer about this change
                </label>

                {pending.error && (
                  <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                    <p>{pending.error}</p>
                    {pending.stale && (
                      <button
                        type="button"
                        onClick={() => {
                          setPending(null);
                          setReloadKey((k) => k + 1);
                        }}
                        className="mt-2 rounded-lg border border-red-300 px-3 py-1 font-semibold hover:bg-red-100"
                      >
                        Refresh calendar
                      </button>
                    )}
                  </div>
                )}

                <div className="mt-6 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPending(null)}
                    disabled={pending.state === "saving"}
                    className={secondary}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={confirmMove}
                    disabled={pending.state === "saving" || pending.stale}
                    className={primary}
                  >
                    {pending.state === "saving" ? "Moving..." : "Confirm move"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
