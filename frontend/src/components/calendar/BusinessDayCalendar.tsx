import { useEffect, useState } from "react";
import { apiFetch } from "../../services/api";
import AppointmentDialog from "./AppointmentDialog";

type CalStaff = { id: string; name: string; title: string | null; active: boolean };
type Block = { startsAt: string; endsAt: string; staffId: string | null };
type CalTimeOff = { id: string; startsAt: string; endsAt: string; staffId: string | null; reason?: string | null };

type CalAppointment = {
  id: string;
  staffId: string;
  startsAt: string;
  endsAt: string;
  status: string;
  customerName: string;
  serviceName: string;
  rescheduleCount: number;
};

type CalendarResponse = {
  success: boolean;
  timeZone: string;
  staff: CalStaff[];
  appointments: Record<string, unknown>[];
  workingIntervals: Block[];
  timeOff: CalTimeOff[];
};

// The backend only supports Johannesburg time for now (SAST, UTC+2, no daylight saving).
const BUSINESS_TZ = "Africa/Johannesburg";
const PX_PER_MIN = 1.2;
const MIN_BLOCK_PX = 20;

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
    status: str(raw.status).toUpperCase(),
    customerName,
    serviceName: str(raw.serviceName) || str(service.name) || "Appointment",
    rescheduleCount: Number(raw.rescheduleCount ?? 0) || 0,
  };
};

const STATUS_STYLES: Record<string, string> = {
  CONFIRMED: "border-sky-300 bg-sky-100 text-sky-900",
  RESCHEDULED: "border-violet-300 bg-violet-100 text-violet-900",
  COMPLETED: "border-emerald-300 bg-emerald-100 text-emerald-900",
  NO_SHOW: "border-red-300 bg-red-100 text-red-900",
  CANCELLED: "border-slate-200 bg-slate-100 text-slate-500 line-through opacity-70",
};
const statusStyle = (status: string) => STATUS_STYLES[status] ?? "border-slate-300 bg-slate-100 text-slate-800";

const todayIn = (tz: string): string => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());

const addDays = (date: string, n: number): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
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

const hourLabel = (h: number): string => `${String(h).padStart(2, "0")}:00`;

export default function BusinessDayCalendar() {
  const [date, setDate] = useState(() => todayIn(BUSINESS_TZ));
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selected, setSelected] = useState<CalAppointment | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const from = dayStartIso(date, BUSINESS_TZ);
        const to = dayStartIso(addDays(date, 1), BUSINESS_TZ);
        const res = await apiFetch<CalendarResponse>(
          `/business/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
        );
        if (!cancelled) setData(res);
      } catch (err) {
        console.error("Calendar fetch error:", err);
        if (!cancelled) setError(err instanceof Error && err.message ? err.message : "Unable to load the calendar.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [date, reloadKey]);

  const timeZone = data?.timeZone ?? BUSINESS_TZ;
  const dayStartMs = +new Date(dayStartIso(date, timeZone));
  const minutesOf = (iso: string): number =>
    Math.min(1440, Math.max(0, (+new Date(iso) - dayStartMs) / 60_000));

  const appointments = (data?.appointments ?? []).map(normalizeAppointment).filter((a) => a.startsAt);
  const staff = data?.staff ?? [];

  // Visible hours: working hours for the day, widened to fit any appointment.
  let startMin = 8 * 60;
  let endMin = 18 * 60;
  const spans = [
    ...(data?.workingIntervals ?? []).map((b) => [minutesOf(b.startsAt), minutesOf(b.endsAt)] as const),
    ...appointments.map((a) => [minutesOf(a.startsAt), minutesOf(a.endsAt)] as const),
  ].filter(([s, e]) => e > s);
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

  const place = (startsAt: string, endsAt: string) => {
    const s = minutesOf(startsAt);
    const e = minutesOf(endsAt);
    return {
      top: (s - startMin) * PX_PER_MIN,
      height: Math.max((e - s) * PX_PER_MIN, MIN_BLOCK_PX),
    };
  };

  const isToday = date === todayIn(timeZone);
  const nowMin = (nowMs - dayStartMs) / 60_000;
  const showNow = isToday && nowMin >= startMin && nowMin <= endMin;

  const heading = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-ZA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return (
    <section aria-label="Business calendar" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">{heading}</h2>
          <p className="text-xs text-slate-500">Times shown in {timeZone}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setDate((d) => addDays(d, -1))}
            aria-label="Previous day"
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            ←
          </button>
          <button
            type="button"
            onClick={() => setDate(todayIn(timeZone))}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setDate((d) => addDays(d, 1))}
            aria-label="Next day"
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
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
      ) : staff.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">
          No staff yet. Invite a team member to see their calendar here.
        </p>
      ) : (
        <div className={`overflow-x-auto ${loading ? "opacity-60" : ""}`}>
          <div
            className="grid min-w-max"
            style={{ gridTemplateColumns: `56px repeat(${staff.length}, minmax(170px, 1fr))` }}
          >
            {/* Header row */}
            <div className="sticky left-0 z-20 border-b border-slate-200 bg-white" />
            {staff.map((member) => (
              <div key={member.id} className="border-b border-l border-slate-200 bg-white px-3 py-2">
                <p className="truncate text-sm font-semibold text-slate-900">{member.name}</p>
                <p className="truncate text-xs text-slate-500">
                  {member.title ?? "Staff"}
                  {!member.active && " • Inactive"}
                </p>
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

            {/* Staff columns */}
            {staff.map((member) => {
              const working = (data?.workingIntervals ?? []).filter((b) => b.staffId === member.id);
              const off = (data?.timeOff ?? []).filter((t) => t.staffId === null || t.staffId === member.id);
              const mine = appointments.filter((a) => a.staffId === member.id);

              return (
                <div
                  key={member.id}
                  className="relative border-l border-slate-200 bg-slate-100"
                  style={{ height: totalHeight }}
                >
                  {/* Working hours (white) over a grey "unavailable" background */}
                  {working.map((b, i) => {
                    const { top, height } = place(b.startsAt, b.endsAt);
                    return (
                      <div
                        key={`w-${i}`}
                        className="absolute inset-x-0 bg-white"
                        style={{ top, height: Math.max(height, 0) }}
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
                    const { top, height } = place(t.startsAt, t.endsAt);
                    return (
                      <div
                        key={`o-${t.id}`}
                        className="absolute inset-x-0 overflow-hidden border-y border-amber-300 bg-amber-100/80 px-2 py-1 text-[10px] font-semibold text-amber-900"
                        style={{ top, height }}
                        title={t.reason ?? "Time off"}
                      >
                        Time off{t.reason ? ` • ${t.reason}` : ""}
                      </div>
                    );
                  })}

                  {/* Appointments */}
                  {mine.map((a) => {
                    const { top, height } = place(a.startsAt, a.endsAt);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSelected(a)}
                        aria-label={`${a.serviceName} for ${a.customerName}, ${timeLabel(a.startsAt, timeZone)} to ${timeLabel(a.endsAt, timeZone)}, ${a.status.toLowerCase()}`}
                        className={`absolute inset-x-1 overflow-hidden rounded-md border px-2 py-1 text-left text-[11px] leading-tight shadow-sm transition hover:brightness-95 ${statusStyle(a.status)}`}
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
          appointment={selected}
          staffName={staff.find((m) => m.id === selected.staffId)?.name ?? ""}
          onClose={() => setSelected(null)}
          onChanged={() => setReloadKey((k) => k + 1)}
        />
      )}
    </section>
  );
}