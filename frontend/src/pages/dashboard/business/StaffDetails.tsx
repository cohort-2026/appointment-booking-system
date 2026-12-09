import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import toast from "react-hot-toast";
import { useAuth } from "../../../hooks/useAuth";
import { ApiError, apiFetch } from "../../../services/api";
import { DashboardSkeleton } from "@/components/dashboard/DashboardSkeleton";

type ServiceItem = {
  id: string;
  name: string;
  durationMinutes: number;
  expectedPrice: number | string | null;
  active: boolean;
};

type Interval = { start: string; end: string };
type WeeklySchedule = Record<string, Interval[]>;

// Shape the backend uses: one rule per block, several rules per day = split shift.
type HoursRule = { dayOfWeek: number; startTime: string; endTime: string; active?: boolean };

type Conflict = { id: string; startsAt: string; endsAt: string };
type TimeOffEntry = { id: string; startsAt: string; endsAt: string; reason: string | null };

type StaffView = {
  id: string;
  name: string;
  title: string;
  titleRaw: string;
  email: string;
  phone: string;
  active: boolean;
};

const DAYS_OF_WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// ASSUMPTION 1: backend dayOfWeek uses 0 = Sunday. If days are shifted by one, change this map only.
const DAY_INDEX: Record<string, number> = {
  Sunday: 0,
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
};

const emptySchedule = (): WeeklySchedule =>
  Object.fromEntries(DAYS_OF_WEEK.map((day) => [day, [] as Interval[]]));

const rulesToSchedule = (rules: HoursRule[]): WeeklySchedule => {
  const schedule = emptySchedule();
  for (const rule of rules) {
    if (rule.active === false) continue;
    const day = DAYS_OF_WEEK.find((d) => DAY_INDEX[d] === rule.dayOfWeek);
    if (!day) continue;
    schedule[day].push({ start: rule.startTime.slice(0, 5), end: rule.endTime.slice(0, 5) });
  }
  for (const day of DAYS_OF_WEEK) schedule[day].sort((a, b) => a.start.localeCompare(b.start));
  return schedule;
};

const scheduleToRules = (schedule: WeeklySchedule): HoursRule[] =>
  DAYS_OF_WEEK.flatMap((day) =>
    (schedule[day] ?? []).map((iv) => ({
      dayOfWeek: DAY_INDEX[day],
      startTime: iv.start,
      endTime: iv.end,
      active: true,
    }))
  );

const plusHour = (time: string): string => {
  const [h, m] = time.split(":").map(Number);
  return `${String(Math.min(h + 1, 23)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

const validateSchedule = (schedule: WeeklySchedule): string | null => {
  for (const day of DAYS_OF_WEEK) {
    const sorted = [...(schedule[day] ?? [])].sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 0; i < sorted.length; i++) {
      const { start, end } = sorted[i];
      if (!start || !end) return `${day}: fill in both start and end times.`;
      if (start >= end) return `${day}: each interval must end after it starts.`;
      if (i > 0 && start < sorted[i - 1].end) return `${day}: intervals must not overlap.`;
    }
  }
  return null;
};

const str = (v: unknown): string => (typeof v === "string" ? v : "");

// ASSUMPTION 2: field names on the staff object. Adjust here if the real response differs.
const normalizeStaff = (raw: Record<string, unknown>): { view: StaffView; serviceIds: string[] } => {
  const user = (raw.user ?? {}) as Record<string, unknown>;
  const name =
    str(raw.name) ||
    str(raw.fullName) ||
    str(user.name) ||
    [str(raw.firstName ?? user.firstName), str(raw.lastName ?? user.lastName)].filter(Boolean).join(" ") ||
    "Staff member";

  const rawServices = (raw.serviceIds ?? raw.assignedServiceIds ?? raw.services ?? []) as unknown[];
  const serviceIds = rawServices
    .map((s) => {
      if (typeof s === "string") return s;
      const o = (s ?? {}) as Record<string, unknown>;
      const nested = (o.service ?? {}) as Record<string, unknown>;
      return str(o.serviceId) || str(nested.id) || str(o.id);
    })
    .filter(Boolean);

  return {
    view: {
      id: str(raw.id),
      name,
      title: str(raw.title) || str(raw.role),
      titleRaw: str(raw.title),
      email: str(raw.email) || str(user.email),
      phone: str(raw.phone) || str(user.phone),
      active: raw.active !== false,
    },
    serviceIds,
  };
};

// Builds "2026-12-10T09:00:00+02:00" from a datetime-local value and the business time zone.
const toOffsetIso = (local: string, timeZone: string): string => {
  const probe = new Date(`${local}:00Z`);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(probe);
  const raw = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-]\d{2}):?(\d{2})?/.exec(raw);
  const offset = m ? `${m[1]}:${m[2] ?? "00"}` : "+00:00";
  return `${local}:00${offset}`;
};

const formatWhen = (iso: string, timeZone: string): string =>
  new Date(iso).toLocaleString("en-ZA", { timeZone, dateStyle: "medium", timeStyle: "short" });

const conflictsFrom = (err: unknown): Conflict[] => {
  if (!(err instanceof ApiError)) return [];
  const list = (err.data as unknown as { conflicts?: Conflict[] } | null)?.conflicts;
  return Array.isArray(list) ? list : [];
};

const messageFrom = (err: unknown, fallback: string): string =>
  err instanceof Error && err.message ? err.message : fallback;

function ConflictList({ items, timeZone }: { items: Conflict[]; timeZone: string }) {
  if (items.length === 0) return null;
  return (
    <div role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
      <p className="font-semibold">These booked appointments clash with this change:</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {items.map((c) => (
          <li key={c.id}>
            {formatWhen(c.startsAt, timeZone)} to {formatWhen(c.endsAt, timeZone)}
          </li>
        ))}
      </ul>
      <p className="mt-2">Move or cancel them first, then try again.</p>
    </div>
  );
}

export default function StaffDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  const [staff, setStaff] = useState<StaffView | null>(null);
  const [allServices, setAllServices] = useState<ServiceItem[]>([]);
  const [assignedIds, setAssignedIds] = useState<string[]>([]);

  const [schedule, setSchedule] = useState<WeeklySchedule>(emptySchedule);
  const [businessSchedule, setBusinessSchedule] = useState<WeeklySchedule>(emptySchedule);
  const [inherits, setInherits] = useState(false);
  const [hoursConflicts, setHoursConflicts] = useState<Conflict[]>([]);

  const [timeOff, setTimeOff] = useState<TimeOffEntry[]>([]);
  const [timeZone, setTimeZone] = useState<string | null>(null);
  const [toStart, setToStart] = useState("");
  const [toEnd, setToEnd] = useState("");
  const [toReason, setToReason] = useState("");
  const [addingTimeOff, setAddingTimeOff] = useState(false);
  const [timeOffConflicts, setTimeOffConflicts] = useState<Conflict[]>([]);
  const [timeOffError, setTimeOffError] = useState<string | null>(null);

  const [fetching, setFetching] = useState(true);
  const [savingServices, setSavingServices] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [titleDraft, setTitleDraft] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [confirmingDeactivate, setConfirmingDeactivate] = useState(false);
  const [statusConflicts, setStatusConflicts] = useState<Conflict[]>([]);

  const timeOffPath = `/business/staff/${id}/time-off`;

  const fetchTimeOff = async () => {
    const from = new Date();
    const to = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    const res = await apiFetch<{ success: boolean; timeZone: string; timeOff: TimeOffEntry[] }>(
      `${timeOffPath}?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`
    );
    setTimeZone(res.timeZone);
    setTimeOff(res.timeOff ?? []);
  };

  useEffect(() => {
    if (!user) return;

    if (user.role !== "BUSINESS_OWNER") {
      navigate("/login", { replace: true });
      return;
    }

    const loadData = async () => {
      setFetching(true);
      setLoadError(null);
      try {
        const [svcRes, staffRes, hoursRes] = await Promise.all([
          apiFetch<{ success: boolean; services: ServiceItem[] }>("/business/services"),
          apiFetch<{ success: boolean; staff: Record<string, unknown> }>(`/business/staff/${id}`),
          apiFetch<{
            success: boolean;
            schedule: HoursRule[];
            businessSchedule: HoursRule[];
            inheritsBusinessSchedule: boolean;
          }>(`/business/staff/${id}/availability`),
        ]);

        const normalized = normalizeStaff(staffRes.staff);
        setAllServices(svcRes.services ?? []);
        setStaff(normalized.view);
        setTitleDraft(normalized.view.titleRaw);
        setAssignedIds(normalized.serviceIds);
        setSchedule(rulesToSchedule(hoursRes.schedule ?? []));
        setBusinessSchedule(rulesToSchedule(hoursRes.businessSchedule ?? []));
        setInherits(hoursRes.inheritsBusinessSchedule === true);
        await fetchTimeOff();
      } catch (err) {
        console.error("Staff details fetch error:", err);
        setLoadError("We couldn't load this staff profile. Please try again.");
      } finally {
        setFetching(false);
      }
    };

    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, user, navigate, reloadKey]);

  const patchStaff = async (body: { title?: string | null; active?: boolean }): Promise<boolean> => {
    if (!staff) return false;
    setSavingProfile(true);
    setStatusConflicts([]);
    try {
      const res = await apiFetch<{ success: boolean; staff: Record<string, unknown> }>(
        `/business/staff/${staff.id}`,
        { method: "PATCH", body: JSON.stringify(body) }
      );
      const updated = normalizeStaff(res.staff);
      setStaff(updated.view);
      setTitleDraft(updated.view.titleRaw);
      return true;
    } catch (err) {
      setStatusConflicts(conflictsFrom(err));
      toast.error(messageFrom(err, "Could not update this staff member."));
      return false;
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveTitle = async () => {
    const next = titleDraft.trim();
    if (await patchStaff({ title: next || null })) toast.success("Job title saved.");
  };

  const handleSetActive = async (next: boolean) => {
    setConfirmingDeactivate(false);
    if (await patchStaff({ active: next })) {
      toast.success(next ? "Staff member reactivated." : "Staff member deactivated.");
    }
  };

  const toggleService = (serviceId: string) => {
    setAssignedIds((prev) =>
      prev.includes(serviceId) ? prev.filter((sId) => sId !== serviceId) : [...prev, serviceId]
    );
  };

  const handleSaveServices = async () => {
    if (!staff) return;
    setSavingServices(true);
    try {
      await apiFetch(`/business/staff/${staff.id}/services`, {
        method: "PUT",
        body: JSON.stringify({ serviceIds: assignedIds }),
      });
      toast.success("Service assignments updated. Customers can now book these services.");
    } catch (err) {
      toast.error(messageFrom(err, "Could not update service assignments."));
    } finally {
      setSavingServices(false);
    }
  };

  const toggleInherits = (checked: boolean) => {
    setHoursConflicts([]);
    setInherits(checked);
    if (!checked && DAYS_OF_WEEK.every((d) => (schedule[d] ?? []).length === 0)) {
      setSchedule(JSON.parse(JSON.stringify(businessSchedule)) as WeeklySchedule);
    }
  };

  const toggleDay = (day: string, working: boolean) => {
    setSchedule((prev) => ({
      ...prev,
      [day]: working ? [{ start: "09:00", end: "17:00" }] : [],
    }));
  };

  const updateInterval = (day: string, index: number, patch: Partial<Interval>) => {
    setSchedule((prev) => ({
      ...prev,
      [day]: (prev[day] ?? []).map((iv, i) => (i === index ? { ...iv, ...patch } : iv)),
    }));
  };

  const addInterval = (day: string) => {
    setSchedule((prev) => {
      const current = prev[day] ?? [];
      const last = current[current.length - 1];
      const next: Interval = last
        ? { start: last.end, end: plusHour(last.end) }
        : { start: "09:00", end: "17:00" };
      return { ...prev, [day]: [...current, next] };
    });
  };

  const removeInterval = (day: string, index: number) => {
    setSchedule((prev) => ({
      ...prev,
      [day]: (prev[day] ?? []).filter((_, i) => i !== index),
    }));
  };

  const handleSaveSchedule = async () => {
    if (!staff) return;
    setHoursConflicts([]);

    if (!inherits) {
      const problem = validateSchedule(schedule);
      if (problem) {
        toast.error(problem);
        return;
      }
    }

    setSavingSchedule(true);
    try {
      await apiFetch(`/business/staff/${staff.id}/availability`, {
        method: "PUT",
        body: JSON.stringify({
          availability: inherits ? [] : scheduleToRules(schedule),
          inheritsBusinessSchedule: inherits,
        }),
      });
      toast.success("Weekly hours saved.");
    } catch (err) {
      setHoursConflicts(conflictsFrom(err));
      toast.error(messageFrom(err, "Failed to save schedule."));
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleAddTimeOff = async () => {
    setTimeOffError(null);
    setTimeOffConflicts([]);
    if (!timeZone) {
      setTimeOffError("Time zone not loaded yet. Please retry.");
      return;
    }
    if (!toStart || !toEnd) {
      setTimeOffError("Choose both a start and an end.");
      return;
    }
    if (toEnd <= toStart) {
      setTimeOffError("Time off must end after it starts.");
      return;
    }

    setAddingTimeOff(true);
    try {
      await apiFetch(timeOffPath, {
        method: "POST",
        body: JSON.stringify({
          startsAt: toOffsetIso(toStart, timeZone),
          endsAt: toOffsetIso(toEnd, timeZone),
          reason: toReason.trim() || null,
        }),
      });
      toast.success("Time off added.");
      setToStart("");
      setToEnd("");
      setToReason("");
      await fetchTimeOff();
    } catch (err) {
      setTimeOffConflicts(conflictsFrom(err));
      setTimeOffError(messageFrom(err, "Could not add time off."));
    } finally {
      setAddingTimeOff(false);
    }
  };

  const handleDeleteTimeOff = async (entryId: string) => {
    try {
      await apiFetch(`${timeOffPath}/${entryId}`, { method: "DELETE" });
      toast.success("Time off removed.");
      await fetchTimeOff();
    } catch (err) {
      toast.error(messageFrom(err, "Could not remove time off."));
    }
  };

  if (loading || fetching) return <DashboardSkeleton detail label="Loading staff profile" />;
  if (loadError || !staff) {
    return (
      <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-5 text-sm text-red-800">
        <p>{loadError ?? "Staff profile could not be loaded."}</p>
        <button
          onClick={() => setReloadKey((k) => k + 1)}
          className="mt-3 rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold hover:bg-red-100"
        >
          Retry
        </button>
      </div>
    );
  }

  const shown = inherits ? businessSchedule : schedule;
  const zone = timeZone ?? "UTC";

  return (
    <div className="text-foreground">
      <div className="mx-auto max-w-7xl">
        {/* Breadcrumb Navigation */}
        <div className="mb-6 flex items-center gap-2 text-sm text-slate-500">
          <Link to="/dashboard/business" className="hover:text-slate-800">Dashboard</Link>
          <span>/</span>
          <Link to="/dashboard/business/staff" className="hover:text-slate-800">Staff</Link>
          <span>/</span>
          <span className="font-semibold text-slate-900">{staff.name}</span>
        </div>

        {/* Staff Header Card */}
        <div className="mb-8 flex flex-col justify-between gap-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:flex-row md:items-center">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-gradient-to-br from-[#0EA5E9] to-[#38BDF8] text-2xl font-bold text-white shadow-sm">
              {staff.name
                .split(" ")
                .map((n) => n[0])
                .join("")
                .slice(0, 2)}
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h1 className="font-heading text-3xl font-bold tracking-tight">{staff.name}</h1>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    staff.active ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                  }`}
                >
                  {staff.active ? "Active" : "Inactive"}
                </span>
              </div>
              {staff.title && <p className="text-sm font-medium text-[#0EA5E9]">{staff.title}</p>}
              {(staff.email || staff.phone) && (
                <p className="mt-1 text-xs text-slate-500">
                  {[staff.email, staff.phone].filter(Boolean).join(" • ")}
                </p>
              )}
            </div>
          </div>

          <button
            onClick={() => navigate("/dashboard/business/staff")}
            className="w-fit rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            ← Back to Team Roster
          </button>
        </div>

        {/* Role and status */}
        <div className="mb-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900">Role and Status</h2>
          <div className="mt-4 grid gap-6 md:grid-cols-2">
            <div>
              <label htmlFor="staff-title" className="text-xs font-semibold text-slate-700">
                Job title
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  id="staff-title"
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  placeholder="e.g. Senior Stylist"
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-[#0EA5E9]"
                />
                <button
                  type="button"
                  onClick={handleSaveTitle}
                  disabled={savingProfile || titleDraft.trim() === staff.titleRaw}
                  className="rounded-xl bg-linear-to-b from-(--primary-gradient-from) to-(--primary-gradient-to) px-4 py-1.5 text-sm font-semibold text-white transition hover:brightness-95 disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-700">Status</p>
              <p className="mt-1 text-xs text-slate-500">
                {staff.active
                  ? "Active: customers can book this person."
                  : "Inactive: customers cannot book this person."}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {staff.active ? (
                  confirmingDeactivate ? (
                    <>
                      <span className="text-xs text-slate-600">
                        Existing appointments must be moved first. Deactivate?
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSetActive(false)}
                        disabled={savingProfile}
                        className="rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        Yes, deactivate
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingDeactivate(false)}
                        className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmingDeactivate(true)}
                      disabled={savingProfile}
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Deactivate
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSetActive(true)}
                    disabled={savingProfile}
                    className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Reactivate
                  </button>
                )}
              </div>
            </div>
          </div>
          <ConflictList items={statusConflicts} timeZone={zone} />
        </div>

        {/* 2-Column Settings Layout */}
        <div className="grid gap-8 lg:grid-cols-2">
          {/* Section 1: Service Qualification */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div>
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Service Qualifications</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Check the services this staff member is authorized to perform.
                  </p>
                </div>
                <span className="rounded-lg bg-sky-50 px-2 py-1 text-xs font-bold text-sky-700">
                  {assignedIds.length} Assigned
                </span>
              </div>

              {allServices.length === 0 ? (
                <p className="mt-6 text-sm text-slate-500">
                  No active business services available. Add services in the Service Catalog first.
                </p>
              ) : (
                <div className="mt-6 space-y-3">
                  {allServices.map((svc) => {
                    const isChecked = assignedIds.includes(svc.id);
                    return (
                      <label
                        key={svc.id}
                        className={`flex cursor-pointer items-center justify-between rounded-xl border p-4 transition ${
                          isChecked
                            ? "border-sky-300 bg-sky-50/50"
                            : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleService(svc.id)}
                            className="h-4 w-4 rounded border-slate-300 text-[#0EA5E9] focus:ring-[#0EA5E9]"
                          />
                          <div>
                            <p className="text-sm font-semibold text-slate-800">{svc.name}</p>
                            <p className="text-xs text-slate-500">{svc.durationMinutes} mins • R{svc.expectedPrice ?? 0}</p>
                          </div>
                        </div>

                        <span className="text-xs font-medium text-slate-400">
                          {isChecked ? "Eligible" : "Unassigned"}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              onClick={handleSaveServices}
              disabled={savingServices}
              className="mt-6 w-full rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#38BDF8] py-2.5 text-sm font-semibold text-white shadow-sm transition hover:shadow-md hover:brightness-105 disabled:opacity-50"
            >
              {savingServices ? "Saving..." : "Save Service Assignments"}
            </button>
          </div>

          {/* Section 2: Weekly Working Hours (split shifts + inherit) */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Weekly Schedule</h2>
              <p className="mt-1 text-xs text-slate-500">
                Set the hours when customers can book this staff member. Add a second interval for a split shift or a break.
              </p>

              <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={inherits}
                  onChange={(e) => toggleInherits(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0EA5E9] focus:ring-[#0EA5E9]"
                />
                Use business hours
              </label>
              {inherits && (
                <p className="mt-1 text-xs text-slate-500">
                  Showing the business hours (inherited). Untick to set hours just for this person.
                </p>
              )}

              <div className="mt-4 divide-y divide-slate-100">
                {DAYS_OF_WEEK.map((day) => {
                  const intervals = shown[day] ?? [];
                  const working = intervals.length > 0;
                  return (
                    <div key={day} className="flex flex-wrap items-start justify-between gap-3 py-3">
                      <div className="flex w-28 items-center gap-3 pt-1">
                        <input
                          type="checkbox"
                          id={`work-${day}`}
                          checked={working}
                          disabled={inherits}
                          onChange={(e) => toggleDay(day, e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-[#0EA5E9] focus:ring-[#0EA5E9]"
                        />
                        <label htmlFor={`work-${day}`} className="text-sm font-semibold text-slate-800">
                          {day.slice(0, 3)}
                        </label>
                      </div>

                      {working ? (
                        <div className="flex flex-col items-end gap-2">
                          {intervals.map((iv, index) => (
                            <div key={index} className="flex items-center gap-2">
                              <input
                                type="time"
                                aria-label={`${day} interval ${index + 1} start`}
                                value={iv.start}
                                disabled={inherits}
                                onChange={(e) => updateInterval(day, index, { start: e.target.value })}
                                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9] disabled:bg-slate-50 disabled:text-slate-500"
                              />
                              <span className="text-xs text-slate-400">to</span>
                              <input
                                type="time"
                                aria-label={`${day} interval ${index + 1} end`}
                                value={iv.end}
                                disabled={inherits}
                                onChange={(e) => updateInterval(day, index, { end: e.target.value })}
                                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9] disabled:bg-slate-50 disabled:text-slate-500"
                              />
                              {!inherits && (
                                <button
                                  type="button"
                                  aria-label={`Remove ${day} interval ${index + 1}`}
                                  onClick={() => removeInterval(day, index)}
                                  className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-50 hover:text-red-600"
                                >
                                  ✕
                                </button>
                              )}
                            </div>
                          ))}
                          {!inherits && (
                            <button
                              type="button"
                              onClick={() => addInterval(day)}
                              className="text-xs font-semibold text-[#0EA5E9] hover:underline"
                            >
                              + Add interval
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="pt-1 text-xs font-medium italic text-slate-400">Day Off</span>
                      )}
                    </div>
                  );
                })}
              </div>

              <ConflictList items={hoursConflicts} timeZone={zone} />
            </div>

            <button
              onClick={handleSaveSchedule}
              disabled={savingSchedule}
              className="mt-6 w-full rounded-xl bg-linear-to-b from-(--primary-gradient-from) to-(--primary-gradient-to) py-2.5 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 disabled:opacity-50"
            >
              {savingSchedule ? "Saving..." : "Save Working Hours"}
            </button>
          </div>
        </div>

        {/* Section 3: Time off */}
        <div className="mt-8 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900">Time Off</h2>
          <p className="mt-1 text-xs text-slate-500">
            Block dates when this staff member cannot be booked. Times are in the business time zone ({zone}).
          </p>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs font-semibold text-slate-700">
              Starts
              <input
                type="datetime-local"
                value={toStart}
                onChange={(e) => setToStart(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9]"
              />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Ends
              <input
                type="datetime-local"
                value={toEnd}
                onChange={(e) => setToEnd(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9]"
              />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Reason (optional)
              <input
                type="text"
                maxLength={500}
                value={toReason}
                onChange={(e) => setToReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9]"
              />
            </label>
            <div className="flex items-end">
              <button
                type="button"
                onClick={handleAddTimeOff}
                disabled={addingTimeOff}
                className="w-full rounded-xl bg-linear-to-b from-(--primary-gradient-from) to-(--primary-gradient-to) py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-95 disabled:opacity-50"
              >
                {addingTimeOff ? "Adding..." : "Add time off"}
              </button>
            </div>
          </div>

          {timeOffError && (
            <p role="alert" className="mt-3 text-xs font-medium text-red-700">
              {timeOffError}
            </p>
          )}
          <ConflictList items={timeOffConflicts} timeZone={zone} />

          {timeOff.length === 0 ? (
            <p className="mt-6 text-sm text-slate-500">No upcoming time off.</p>
          ) : (
            <ul className="mt-6 divide-y divide-slate-100">
              {timeOff.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">
                      {formatWhen(entry.startsAt, zone)} to {formatWhen(entry.endsAt, zone)}
                    </p>
                    {entry.reason && <p className="text-xs text-slate-500">{entry.reason}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteTimeOff(entry.id)}
                    className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-red-600"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}