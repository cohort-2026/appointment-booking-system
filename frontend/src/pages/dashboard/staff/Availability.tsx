import { useEffect, useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import { formatSast, sastDate } from "../../../lib/bookingTime";
import { createStaffTimeOff, deleteStaffTimeOff, fetchStaffTimeOff, type StaffTimeOffEntry } from "../../../services/staff";
import { fetchStaffAvailability, saveStaffAvailability, type StaffAvailabilityRule, type StaffHoursResponse } from "../../../services/staff";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { ApiError } from "../../../services/api";
import { Link } from "react-router-dom";

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
type Shift = { startTime: string; endTime: string };
type WeeklySchedule = Shift[][];
const emptySchedule = (): WeeklySchedule => days.map(() => []);
type Conflict = { id: string; startsAt: string; endsAt: string | null };
function conflictsFrom(error: unknown): Conflict[] {
  if (!(error instanceof ApiError)) return [];
  const conflicts = (error.data as { conflicts?: Conflict[] } | null)?.conflicts;
  return Array.isArray(conflicts) ? conflicts : [];
}
function Conflicts({ items }: { items: Conflict[] }) {
  if (!items.length) return null;
  return <div className="mx-4 mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
    <p className="font-semibold">Appointments to move first</p>
    <ul className="my-2 space-y-1">{items.map(item => <li key={item.id}>{formatSast(item.startsAt)}{item.endsAt ? ` – ${formatSast(item.endsAt)}` : ""}</li>)}</ul>
    <Link to="/dashboard/staff/appointments" className="font-semibold text-sky-700 hover:underline">Open my diary</Link>
  </div>;
}

function toSchedule(rules: StaffAvailabilityRule[]): WeeklySchedule {
  const schedule = emptySchedule();
  for (const rule of rules) {
    if (rule.active) schedule[rule.dayOfWeek].push({ startTime: rule.startTime, endTime: rule.endTime });
  }
  return schedule.map(intervals => intervals.sort((a, b) => a.startTime.localeCompare(b.startTime)));
}

export default function StaffAvailability() {
  const [schedule, setSchedule] = useState<WeeklySchedule>(emptySchedule);
  const [businessSchedule, setBusinessSchedule] = useState<WeeklySchedule>(emptySchedule);
  const [inherits, setInherits] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [loadAttempt, setLoadAttempt] = useState(0);

  function applyHours(response: StaffHoursResponse) {
    setSchedule(toSchedule(response.schedule));
    setBusinessSchedule(toSchedule(response.businessSchedule));
    setInherits(response.inheritsBusinessSchedule);
  }

  useEffect(() => {
    let active = true;
    void fetchStaffAvailability()
      .then(response => { if (active) applyHours(response); })
      .catch((error: unknown) => { if (active) setLoadError(error instanceof Error ? error.message : "Unable to load availability."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadAttempt]);

  function updateDay(day: number, intervals: Shift[]) {
    setSchedule(current => current.map((value, index) => index === day ? intervals : value));
    setSaveError(null);
  }

  function toggleInheritance(checked: boolean) {
    if (!checked && schedule.every(intervals => intervals.length === 0)) {
      setSchedule(businessSchedule.map(intervals => intervals.map(interval => ({ ...interval }))));
    }
    setInherits(checked);
    setSaveError(null);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const availability = inherits ? [] : schedule.flatMap((intervals, dayOfWeek) =>
      intervals.map(interval => ({ ...interval, dayOfWeek, active: true })));
    for (const [day, intervals] of schedule.entries()) {
      if (inherits) break;
      const sorted = [...intervals].sort((a, b) => a.startTime.localeCompare(b.startTime));
      if (sorted.some((interval, index) => !interval.startTime || !interval.endTime || interval.startTime >= interval.endTime ||
        (index > 0 && interval.startTime < sorted[index - 1].endTime))) {
        setSaveError(`${days[day]}: enter valid, non-overlapping intervals.`);
        return;
      }
    }
    setSaving(true);
    setSaveError(null);
    setConflicts([]);
    try {
      applyHours(await saveStaffAvailability(availability, inherits));
      toast.success("Your weekly availability was saved.");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Unable to save availability.");
      setConflicts(conflictsFrom(error));
    } finally { setSaving(false); }
  }

  if (loading) return <div role="status" aria-label="Loading availability" className="mx-auto h-80 max-w-4xl animate-pulse rounded-xl bg-white"><span className="sr-only">Loading your weekly availability.</span></div>;
  if (loadError) return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-900"><p>{loadError}</p><Button variant="outline" type="button" onClick={() => { setLoading(true); setLoadError(null); setLoadAttempt(attempt => attempt + 1); }} className="mt-3 rounded-md border border-red-300 px-3 py-2 text-sm font-semibold">Retry</Button></div>;

  const displayed = inherits ? businessSchedule : schedule;
  return <div className="mx-auto max-w-4xl space-y-5">
    <div><p className="text-xs font-semibold uppercase tracking-widest text-sky-700">Staff account</p><h1 className="mt-2 font-heading text-3xl font-bold tracking-tight">Working hours</h1><p className="mt-1 text-sm text-slate-600">Your weekly hours and time off · SAST.</p></div>
    <form onSubmit={save} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="space-y-2 border-b border-sky-200 bg-sky-50 p-4">
        <label className="flex items-center gap-2 text-sm font-semibold text-sky-950"><input type="checkbox" checked={inherits} disabled={saving} onChange={event => toggleInheritance(event.target.checked)} />Use business hours</label>
        <p className="text-sm text-sky-950">{inherits ? "Follows the business schedule." : "Custom hours within business opening times."}</p>
        {businessSchedule.every(intervals => intervals.length === 0) && <p className="text-sm text-amber-900">Your business has no active hours. Ask the owner to set them.</p>}
      </div>
      <fieldset disabled={saving || inherits} className="divide-y divide-slate-100">
        {days.map((day, dayOfWeek) => <div key={day} className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-900"><input type="checkbox" aria-label={`${day} available`} checked={displayed[dayOfWeek].length > 0}
              onChange={event => updateDay(dayOfWeek, event.target.checked ? [{ startTime: "09:00", endTime: "17:00" }] : [])} />{day}</label>
            <p className="text-xs text-slate-500">Business: {businessSchedule[dayOfWeek].map(interval => `${interval.startTime}–${interval.endTime}`).join(", ") || "Closed"}</p>
          </div>
          {displayed[dayOfWeek].length === 0 && <p className="text-sm text-slate-500">Closed</p>}
          {displayed[dayOfWeek].map((interval, index) => <div key={index} className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-medium text-slate-600">From<Input type="time" required aria-label={`${day} interval ${index + 1} start`} value={interval.startTime}
              onChange={event => updateDay(dayOfWeek, schedule[dayOfWeek].map((value, i) => i === index ? { ...value, startTime: event.target.value } : value))}
              className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900 disabled:bg-slate-100" /></label>
            <label className="text-xs font-medium text-slate-600">Until<Input type="time" required aria-label={`${day} interval ${index + 1} end`} value={interval.endTime}
              onChange={event => updateDay(dayOfWeek, schedule[dayOfWeek].map((value, i) => i === index ? { ...value, endTime: event.target.value } : value))}
              className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900 disabled:bg-slate-100" /></label>
            <Button variant="outline" type="button" aria-label={`Remove ${day} interval ${index + 1}`} onClick={() => updateDay(dayOfWeek, schedule[dayOfWeek].filter((_, i) => i !== index))} className="rounded-md border px-3 py-2 text-xs">Remove</Button>
          </div>)}
          <Button variant="outline" type="button" aria-label={`Add ${day} interval`} onClick={() => updateDay(dayOfWeek, [...schedule[dayOfWeek], { startTime: "", endTime: "" }])} className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold disabled:opacity-50">+ Add interval</Button>
        </div>)}
      </fieldset>
      {saveError && <p role="alert" className="border-t border-red-200 bg-red-50 p-4 text-sm text-red-800">{saveError}</p>}
      <Conflicts items={conflicts} />
      <div className="flex justify-end border-t border-slate-100 p-4"><Button type="submit" disabled={saving} className="h-10 px-4">{saving ? "Saving…" : "Save availability"}</Button></div>
    </form>
    <StaffTimeOff />
  </div>;
}

function StaffTimeOff() {
  const [entries, setEntries] = useState<StaffTimeOffEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [reason, setReason] = useState("");
  const [range] = useState(() => {
    const from = new Date(`${sastDate()}T00:00:00+02:00`);
    return { from: from.toISOString(), to: new Date(+from + 365 * 86_400_000).toISOString() };
  });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    void fetchStaffTimeOff(range.from, range.to)
      .then(response => { if (active) setEntries(response.timeOff); })
      .catch((error: unknown) => { if (active) setLoadError(error instanceof Error ? error.message : "Unable to load time off."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [range, reload]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    // Scheduling currently supports SAST only. Do not convert these inputs using the browser timezone.
    const startsAt = new Date(`${starts}:00+02:00`), endsAt = new Date(`${ends}:00+02:00`);
    if (!Number.isFinite(+startsAt) || !Number.isFinite(+endsAt) || endsAt <= startsAt) {
      setWriteError("Choose a valid start and a later end in SAST."); return;
    }
    if (+startsAt >= +new Date(range.to) || +endsAt <= +new Date(range.from)) {
      setWriteError("Choose time off within the next 12 months shown below."); return;
    }
    setBusy(true); setWriteError(null); setConflicts([]);
    try {
      const response = await createStaffTimeOff({ startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), reason });
      setEntries(current => [...current, response.timeOff].sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
      setStarts(""); setEnds(""); setReason("");
      toast.success("Time off saved.");
    } catch (error) { setWriteError(error instanceof Error ? error.message : "Unable to save time off."); setConflicts(conflictsFrom(error)); }
    finally { setBusy(false); }
  }

  async function remove(id: string) {
    if (busy) return;
    setBusy(true); setWriteError(null); setConflicts([]);
    try {
      await deleteStaffTimeOff(id);
      setEntries(current => current.filter(entry => entry.id !== id));
      toast.success("Time off removed.");
    } catch (error) { setWriteError(error instanceof Error ? error.message : "Unable to remove time off."); }
    finally { setBusy(false); }
  }

  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5" aria-labelledby="staff-time-off-title">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 id="staff-time-off-title" className="font-bold text-slate-900">My time off</h2><p className="mt-1 text-sm text-slate-600">Upcoming time off · SAST.</p></div>
      <Button variant="outline" type="button" disabled={busy || loading} onClick={() => setReload(value => value + 1)} className="rounded-md border px-3 py-2 text-xs font-semibold disabled:opacity-50">Refresh time off</Button></div>
    {loading ? <p role="status">Loading time off…</p> : loadError ? <div role="alert" className="text-sm text-red-800"><p>{loadError}</p><Button variant="outline" type="button" onClick={() => setReload(value => value + 1)} className="mt-2 rounded-md border px-3 py-2">Retry time off</Button></div> : <>
      <form onSubmit={add} className="space-y-3">
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-3">
          <label className="min-w-0 text-xs font-medium text-slate-600">Starts (SAST)<Input type="datetime-local" required value={starts} onChange={event => setStarts(event.target.value)} className="mt-1 block rounded-md border px-2 py-2 text-sm" /></label>
          <label className="min-w-0 text-xs font-medium text-slate-600">Ends (SAST)<Input type="datetime-local" required value={ends} onChange={event => setEnds(event.target.value)} className="mt-1 block rounded-md border px-2 py-2 text-sm" /></label>
          <label className="min-w-0 text-xs font-medium text-slate-600">Reason (optional)<Input value={reason} maxLength={500} onChange={event => setReason(event.target.value)} className="mt-1 block rounded-md border px-2 py-2 text-sm" /></label>
        </fieldset>
        <Button type="submit" disabled={busy} className="h-9 px-4">{busy ? "Saving…" : "Add time off"}</Button>
      </form>
      {entries.length === 0 ? <p className="text-sm text-slate-500">No time off in this range.</p> : <ul className="divide-y divide-slate-100">{entries.map(entry => <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
        <div><p>{formatSast(entry.startsAt)} → {formatSast(entry.endsAt)}</p>{entry.reason && <p className="mt-1 whitespace-pre-wrap text-slate-600">{entry.reason}</p>}</div>
        <Button variant="outline" type="button" disabled={busy} onClick={() => void remove(entry.id)} className="rounded-md border px-3 py-2 text-xs font-semibold disabled:opacity-50">Remove time off</Button>
      </li>)}</ul>}
    </>}
    {writeError && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">{writeError}</p>}
    <Conflicts items={conflicts} />
  </section>;
}
