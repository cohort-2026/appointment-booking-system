import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { ApiError, apiFetch } from "../../services/api";
import type { BookingSlot } from "../../services/bookings";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import AppointmentHistoryDrawer from "../booking/AppointmentHistoryDrawer";
import { Button } from "../ui/button";

export type DialogAppointment = {
  id: string;
  staffId: string;
  startsAt: string;
  endsAt: string;
  status: string;
  customerName: string;
  serviceName: string;
  rescheduleCount: number;
  canReschedule?: boolean;
  rescheduleBlockReason?: string | null;
  customerNotes?: string | null;
  clientNotes?: string[];
};

type StaffOption = { id: string; name: string };

type OptionsResponse = {
  success: boolean;
  timeZone: string;
  staff: unknown[];
  selectedStaffId?: string | null;
  slots: BookingSlot[];
  unavailableReason?: string | null;
};

// The backend only supports Johannesburg time for now (SAST, UTC+2).
const TZ = "Africa/Johannesburg";
const MOVABLE_STATUSES = ["CONFIRMED", "RESCHEDULED"];

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

// Staff labels come from the replacement-options response.
const normalizeStaffOption = (raw: unknown): StaffOption => {
  const o = obj(raw);
  const user = obj(o.user);
  return {
    id: str(o.id) || str(o.staffId),
    name:
      str(o.name) ||
      str(o.staffName) ||
      [str(o.firstName ?? user.firstName), str(o.lastName ?? user.lastName)].filter(Boolean).join(" ") ||
      "Staff",
  };
};

const dateIn = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(iso));

const timeIn = (iso: string, timeZone: string): string =>
  new Date(iso).toLocaleTimeString("en-ZA", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const whenIn = (iso: string, timeZone: string): string =>
  new Date(iso).toLocaleString("en-ZA", { timeZone, dateStyle: "medium", timeStyle: "short" });

const messageFrom = (err: unknown): string =>
  err instanceof Error && err.message ? err.message : "Something went wrong. Please try again.";

export default function AppointmentDialog({
  appointment,
  role = "business",
  staffName,
  onClose,
  onChanged,
}: {
  appointment: DialogAppointment;
  role?: "business" | "staff";
  staffName: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [step, setStep] = useState<"details" | "pick" | "confirm">("details");
  const [date, setDate] = useState(() => dateIn(appointment.startsAt, TZ));
  const [staffId, setStaffId] = useState(appointment.staffId);
  const [options, setOptions] = useState<OptionsResponse | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [slot, setSlot] = useState<string | null>(null);
  const [notify, setNotify] = useState(true);
  const [saving, setSaving] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);

  const timeZone = options?.timeZone ?? TZ;
  const movable = appointment.canReschedule !== false && MOVABLE_STATUSES.includes(appointment.status)
    && +new Date(appointment.startsAt) > Date.now();

  useEffect(() => {
    if (step !== "pick") return;
    let cancelled = false;
    const load = async () => {
      setLoadingOptions(true);
      setOptionsError(null);
      setOptions(null);
      setSlot(null);
      try {
        const query = `date=${encodeURIComponent(date)}${role === "business" && staffId ? `&staffId=${encodeURIComponent(staffId)}` : ""}`;
        const res = await apiFetch<OptionsResponse>(
          `/${role}/appointments/${encodeURIComponent(appointment.id)}/reschedule-options?${query}`
        );
        if (!cancelled) setOptions(res);
      } catch (err) {
        if (!cancelled) setOptionsError(messageFrom(err));
      } finally {
        if (!cancelled) setLoadingOptions(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [step, date, staffId, reloadKey, appointment.id, role]);

  const staffOptions = (options?.staff ?? []).map(normalizeStaffOption).filter((s) => s.id);
  const slots = options?.slots ?? [];
  const selectedSlotAvailable = slots.some((candidate) => candidate.startsAt === slot && candidate.status === "AVAILABLE");
  const effectiveStaffId = options?.selectedStaffId ?? staffId;
  const effectiveStaffName = staffOptions.find((s) => s.id === effectiveStaffId)?.name ?? staffName;

  const handleMove = async () => {
    if (!slot || !selectedSlotAvailable || loadingOptions || optionsError) return;
    setSaving(true);
    setMoveError(null);
    try {
      const res = await apiFetch<{ success: boolean; changed: boolean }>(
        `/${role}/appointments/${encodeURIComponent(appointment.id)}/reschedule`,
        {
          method: "PATCH",
          body: JSON.stringify({
            startsAt: slot,
            expectedRescheduleCount: appointment.rescheduleCount,
            notifyCustomer: notify,
            ...(role === "business" && effectiveStaffId ? { staffId: effectiveStaffId } : {}),
          }),
        }
      );
      toast.success(res.changed ? "Appointment moved." : "That is already the current time.");
      onChanged();
      onClose();
    } catch (err) {
      setMoveError(messageFrom(err));
      if (err instanceof ApiError && err.status === 409) setStale(true);
    } finally {
      setSaving(false);
    }
  };

  const buttonBase = "rounded-xl px-4 py-2 text-sm font-semibold transition disabled:opacity-50";
  const secondary = `${buttonBase} border border-slate-200 text-slate-700 hover:bg-slate-50`;
  const primary = `${buttonBase} bg-linear-to-b from-(--primary-gradient-from) to-(--primary-gradient-to) text-primary-foreground hover:brightness-95`;

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose(); }}>
      <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
        onEscapeKeyDown={event => { if (saving) event.preventDefault(); }}
        onInteractOutside={event => { if (saving) event.preventDefault(); }}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <DialogTitle className="text-lg font-bold text-slate-900">
              {step === "details" ? "Appointment" : step === "pick" ? "Choose a new time" : "Confirm move"}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              {appointment.customerName} • {appointment.serviceName}
            </DialogDescription>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-50"
          >
            ✕
          </button>
        </div>

        {step === "details" && (
          <div>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">When</dt>
                <dd className="text-right font-semibold text-slate-900">
                  {whenIn(appointment.startsAt, TZ)} – {timeIn(appointment.endsAt, TZ)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">With</dt>
                <dd className="font-semibold text-slate-900">{staffName || "Unassigned"}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Status</dt>
                <dd className="font-semibold capitalize text-slate-900">
                  {appointment.status.toLowerCase().replaceAll("_", " ")}
                </dd>
              </div>
            </dl>
            {appointment.customerNotes && <div className="mt-4 rounded-lg bg-amber-50 p-3 text-sm">
              <p className="font-medium text-amber-900">Booking note</p>
              <p className="mt-1 whitespace-pre-wrap text-amber-950">{appointment.customerNotes}</p>
            </div>}
            {!!appointment.clientNotes?.length && <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
              <p className="font-medium">Internal client notes</p>
              {appointment.clientNotes.map((note, index) => <p key={index} className="mt-1 whitespace-pre-wrap text-muted-foreground">{note}</p>)}
            </div>}
            {!movable && (
              <p className="mt-4 text-xs text-slate-500">
                {appointment.rescheduleBlockReason ?? "Only future confirmed or rescheduled appointments can be moved."}
              </p>
            )}
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <AppointmentHistoryDrawer role={role} id={appointment.id} startsAt={appointment.startsAt}
                title={`${appointment.serviceName} · ${appointment.customerName}`}
                customerNotes={appointment.customerNotes}
                details={{ customerName: appointment.customerName, service: appointment.serviceName, status: appointment.status,
                  durationMinutes: Math.round((+new Date(appointment.endsAt) - +new Date(appointment.startsAt)) / 60_000) }}
                trigger={<Button variant="outline">History and actions</Button>}
                onSaved={() => { onChanged(); onClose(); }} />
              <button type="button" onClick={onClose} className={secondary}>
                Close
              </button>
              {movable && (
                <button type="button" onClick={() => setStep("pick")} className={primary}>
                  Reschedule
                </button>
              )}
            </div>
          </div>
        )}

        {step === "pick" && (
          <div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-slate-700">
                Date
                <input
                  type="date"
                  value={date}
                  onChange={(e) => e.target.value && setDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9]"
                />
              </label>
              {role === "business" ? <label className="text-xs font-semibold text-slate-700">
                Staff member
                <select
                  value={effectiveStaffId ?? ""}
                  onChange={(e) => setStaffId(e.target.value)}
                  disabled={staffOptions.length === 0}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-[#0EA5E9]"
                >
                  {staffOptions.length === 0 && <option value="">{staffName || "Current staff member"}</option>}
                  {staffOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label> : null}
            </div>

            <div className="mt-4 min-h-24">
              {loadingOptions ? (
                <div className="h-24 animate-pulse rounded-xl bg-slate-100" aria-label="Loading available times" />
              ) : optionsError ? (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  <p>{optionsError}</p>
                  <button
                    type="button"
                    onClick={() => setReloadKey((k) => k + 1)}
                    className="mt-2 rounded-lg border border-red-300 px-3 py-1 font-semibold hover:bg-red-100"
                  >
                    Retry
                  </button>
                </div>
              ) : slots.length === 0 ? (
                <p className="text-sm text-slate-500">
                  {options?.unavailableReason ?? "No free times on this day. Try another date."}
                </p>
              ) : (
                <div className="space-y-3">
                  {options?.unavailableReason && <p className="text-sm text-slate-500">{options.unavailableReason}</p>}
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="group" aria-label="Available times">
                    {slots.map((candidate) => (
                      <button
                        key={candidate.startsAt}
                        type="button"
                        disabled={candidate.status !== "AVAILABLE"}
                        title={candidate.status !== "AVAILABLE" ? "Unavailable" : undefined}
                        aria-pressed={slot === candidate.startsAt}
                        onClick={() => setSlot(candidate.startsAt)}
                        className={`rounded-lg border px-2 py-2 text-xs font-semibold transition ${
                          candidate.status !== "AVAILABLE"
                            ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                            : slot === candidate.startsAt
                            ? "border-sky-400 bg-sky-50 text-sky-900"
                            : "border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {timeIn(candidate.startsAt, timeZone)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setStep("details")} className={secondary}>
                Back
              </button>
              <button type="button" disabled={!selectedSlotAvailable || loadingOptions || !!optionsError} onClick={() => setStep("confirm")} className={primary}>
                Review move
              </button>
            </div>
          </div>
        )}

        {step === "confirm" && slot && (
          <div>
            <p className="text-sm text-slate-700">
              Move <span className="font-semibold">{appointment.customerName}</span>’s{" "}
              <span className="font-semibold">{appointment.serviceName}</span>
            </p>
            <div className="mt-3 space-y-1 rounded-xl bg-slate-50 p-3 text-sm">
              <p>
                <span className="text-slate-500">From:</span>{" "}
                <span className="font-semibold">{whenIn(appointment.startsAt, TZ)}</span>
                {staffName ? ` with ${staffName}` : ""}
              </p>
              <p>
                <span className="text-slate-500">To:</span>{" "}
                <span className="font-semibold">{whenIn(slot, timeZone)}</span>
                {effectiveStaffName ? ` with ${effectiveStaffName}` : ""}
              </p>
            </div>

            <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-slate-800">
              <input
                type="checkbox"
                checked={notify}
                onChange={(e) => setNotify(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#0EA5E9] focus:ring-[#0EA5E9]"
              />
              Email the customer about this change
            </label>

            {moveError && (
              <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <p>{moveError}</p>
                {stale && (
                  <button
                    type="button"
                    onClick={() => {
                      onChanged();
                      onClose();
                    }}
                    className="mt-2 rounded-lg border border-red-300 px-3 py-1 font-semibold hover:bg-red-100"
                  >
                    Refresh calendar
                  </button>
                )}
              </div>
            )}

            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setStep("pick")} disabled={saving} className={secondary}>
                Back
              </button>
              <button type="button" onClick={handleMove} disabled={saving || stale || !selectedSlotAvailable} className={primary}>
                {saving ? "Moving..." : "Confirm move"}
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
