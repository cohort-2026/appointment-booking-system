import { ErrorState } from "../../../components/ui/error-state";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useAuth } from "../../../hooks/useAuth";
import { apiFetch } from "../../../services/api";
import { Card } from "@/components/ui/card";
import { Button } from "../../../components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../../../components/ui/dialog";
import BusinessStaffCalendar from "../../../components/calendar/BusinessStaffCalendar";


// --- Vector Icons ---
const Icons = {
  Search: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" x2="16.65" y1="21" y2="16.65" />
    </svg>
  ),
  Plus: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <line x1="12" x2="12" y1="5" y2="19" />
      <line x1="5" x2="19" y1="12" y2="12" />
    </svg>
  ),
  CalendarGrid: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <line x1="3" x2="21" y1="9" y2="9" />
      <line x1="9" x2="9" y1="3" y2="21" />
    </svg>
  ),
};

export type StaffMember = {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  role: string;
  assignedServices?: string[];
  appointmentsToday: number;
  status: "Active" | "On leave" | "Inactive" | "Pending";
};

type ServiceItem = {
  id: string;
  name: string;
  durationMinutes: number;
  expectedPrice: number | string | null;
  active: boolean;
};


type RawApiStaff = {
  id: string;
  name: string;
  role: string;
  appointmentsToday: number;
  status: string;
  email?: string;
  phone?: string;
  assignedServices?: string[];
  expiresAt?: string;
};


export default function BusinessStaff() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [maxStaff, setMaxStaff] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [fetching, setFetching] = useState(true);

  // Add Staff Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [formName, setFormName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formRole, setFormRole] = useState("");
  const [formServiceIds, setFormServiceIds] = useState<string[]>([]);
  const [inviteServicesOpen, setInviteServicesOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [calendarStaff, setCalendarStaff] = useState<StaffMember | null>(null);

  useEffect(() => {
    if (!user) return;

    if (user.role !== "BUSINESS_OWNER") {
      navigate("/login", { replace: true });
      return;
    }

    const fetchAllData = async () => {
      setFetching(true);
      setLoadError(null);
      try {
        const [dashRes, svcRes] = await Promise.all([
          apiFetch<{
            success: boolean;
            staff?: RawApiStaff[];
            maxStaff: number | null;
          }>("/business/staff"),
          apiFetch<{ success: boolean; services: ServiceItem[] }>("/business/services"),
        ]);

        setStaffList((dashRes.staff ?? []).map((staff) => ({
          ...staff,
          status: (["Active", "On leave", "Inactive", "Pending"].includes(staff.status) ? staff.status : "Inactive") as StaffMember["status"],
        })));
        setMaxStaff(dashRes.maxStaff);

        setServices(svcRes.services ?? []);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "Unable to load this page.");
        console.warn("Could not load staff data:", err);
        toast.error(err instanceof Error ? err.message : "Could not load staff data.");
      } finally {
        setFetching(false);
      }
    };

    void fetchAllData();
  }, [user, navigate, reloadKey]);

  const atStaffLimit = maxStaff !== null && staffList.length >= maxStaff;

  const handleOpenAdd = () => {
    if (atStaffLimit) {
      toast.error(`Your plan's limit of ${maxStaff} staff seats has been reached.`);
      return;
    }
    setFormName("");
    setFormEmail("");
    setFormPhone("");
    setFormRole("");
    setFormServiceIds([]);
    setInviteServicesOpen(false);
    setIsAddModalOpen(true);
  };

  const handleCreateStaff = async (e: FormEvent) => {
    e.preventDefault();

    if (!formName.trim() || !formEmail.trim() || !formRole.trim()) {
      toast.error("Please fill in all required fields.");
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await apiFetch<{
        success: boolean;
        invitation: { id: string; name: string; email: string; role: string; expiresAt: string; assignedServices?: string[] };
      }>("/business/staff/invitations", {
        method: "POST",
        body: JSON.stringify({
          fullName: formName.trim(),
          email: formEmail.trim().toLowerCase(),
          phone: formPhone.trim() || undefined,
          title: formRole.trim(),
          serviceIds: formServiceIds,
        }),
      });

      setStaffList((prev) => [{
        id: response.invitation.id,
        name: response.invitation.name,
        email: response.invitation.email,
        role: response.invitation.role,
        assignedServices: response.invitation.assignedServices ?? [],
        appointmentsToday: 0,
        status: "Pending",
      }, ...prev]);
      toast.success(`Invitation sent to ${response.invitation.email}.`);
      setIsAddModalOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send staff invitation.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredStaff = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return staffList.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q) ||
        (m.email ?? "").toLowerCase().includes(q)
    );
  }, [staffList, searchQuery]);

  // Non-blocking guard
  if (loading || !user) {
    return null;
  }

  if (loadError) return <ErrorState message={loadError} onRetry={() => setReloadKey(value => value + 1)} />;

  return (
    <div className="text-foreground">
      <div>
        <div className="space-y-6">
          <div><p className="text-xs font-semibold uppercase tracking-widest text-sky-700">Business account</p><h1 className="mt-2 font-heading text-3xl font-bold tracking-tight">Team</h1><p className="mt-2 text-sm text-muted-foreground">People, services and working hours.</p></div>
          {/* Search Bar & Action Toolbar (Add Staff button placed below) */}
          <section className="mb-6 flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                <Icons.Search />
              </span>
              <input
                type="text"
                placeholder="Search staff by name or role title..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-2.5 pl-10 pr-4 text-sm text-slate-800 outline-none transition focus:border-[#0EA5E9] focus:bg-white focus:ring-4 focus:ring-sky-100 sm:text-sm"
              />
            </div>

            {/* "Add Staff" button placed below here */}
            <button
              onClick={handleOpenAdd}
              disabled={atStaffLimit}
              className={`flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold transition sm:text-sm ${
                atStaffLimit
                  ? "cursor-not-allowed bg-slate-100 text-slate-400 border border-slate-200"
                  : "bg-gradient-to-r from-[#0EA5E9] to-[#38BDF8] text-white shadow-sm hover:brightness-105"
              }`}
            >
              <Icons.Plus />
              <span>Invite Staff Member</span>
            </button>
          </section>

          {/* Staff Roster Table with Skeletons */}
          <Card className="gap-0 overflow-hidden rounded-lg py-0 shadow-sm">
            <div aria-hidden="true" className="h-1.5 shrink-0 bg-primary" />
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-sky-50/50 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <th className="px-6 py-4">Name</th>
                    <th className="px-6 py-4">Role / Title</th>
                    <th className="px-6 py-4">Appointments Today</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="px-6 py-4 text-right">Schedule &amp; Services</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {fetching ? (
                    Array.from({ length: 3 }).map((_, i) => (
                      <tr key={i} className="animate-pulse">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="h-10 w-10 rounded-full bg-slate-200" />
                            <div className="space-y-2">
                              <div className="h-4 w-32 rounded bg-slate-200" />
                              <div className="h-3 w-40 rounded bg-slate-100" />
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="space-y-2">
                            <div className="h-4 w-28 rounded bg-slate-200" />
                            <div className="h-3 w-36 rounded bg-slate-100" />
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="h-4 w-20 rounded bg-slate-200" />
                        </td>
                        <td className="px-6 py-4">
                          <div className="h-5 w-16 rounded-full bg-slate-200" />
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="ml-auto h-8 w-44 rounded-xl bg-slate-200" />
                        </td>
                      </tr>
                    )))
                  : filteredStaff.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-12 text-center text-sm text-slate-500">
                        {searchQuery ? "No staff members match your search." : "No staff members on roster yet."}
                      </td>
                    </tr>
                  ) : (
                    filteredStaff.map((staff) => (
                      <tr key={staff.id} className="transition hover:bg-slate-50/50">
                        {/* Name & Avatar */}
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-50 font-bold text-sky-700">
                              {staff.name
                                .split(" ")
                                .map((n) => n[0])
                                .join("")
                                .slice(0, 2)}
                            </div>
                            <div>
                              <p className="font-semibold text-slate-900">{staff.status === "Pending" ? staff.name : <Link className="hover:text-sky-700 hover:underline" to={`/dashboard/business/staff/${encodeURIComponent(staff.id)}`}>{staff.name}</Link>}</p>
                              <p className="text-xs text-slate-500">{staff.email || "No email"}</p>
                            </div>
                          </div>
                        </td>

                        {/* Role & Services */}
                        <td className="px-6 py-4">
                          <p className="font-medium text-slate-800">{staff.role}</p>
                          <p className="text-xs text-slate-400 line-clamp-1">
                            {staff.assignedServices && staff.assignedServices.length > 0
                              ? staff.assignedServices.join(", ")
                              : "No qualifications assigned"}
                          </p>
                        </td>

                        {/* Today's appointment count */}
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-800">{staff.appointmentsToday}</span>
                          </div>
                        </td>

                        {/* Status Badge */}
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                              staff.status === "Active"
                                ? "bg-emerald-50 text-emerald-700"
                                : staff.status === "Pending"
                                ? "bg-sky-50 text-sky-700"
                                : staff.status === "On leave"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                staff.status === "Active"
                                  ? "bg-emerald-500"
                                  : staff.status === "Pending"
                                  ? "bg-sky-500"
                                  : staff.status === "On leave"
                                  ? "bg-amber-500"
                                  : "bg-slate-400"
                              }`}
                            />
                            {staff.status}
                          </span>
                        </td>

                        {/* Leads Directly to Actual Calendar Grid */}
                        <td className="px-6 py-4 text-right">
                          <button
                            type="button"
                            onClick={() => setCalendarStaff(staff)}
                            disabled={staff.status === "Pending"}
                            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-[#0EA5E9] hover:text-[#0EA5E9] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {staff.status === "Pending" ? <span>Invitation pending</span> : <><Icons.CalendarGrid /><span>View calendar</span></>}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

      </div>

      {/* --- MODAL 1: Add Staff Member --- */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-2xl sm:p-7">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-xl font-bold text-slate-900">Invite Staff Member</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  The invite link expires in 7 days. The staff member sets their own password.
                </p>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateStaff} className="mt-5 space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Dr. Jane Wilson"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#0EA5E9] focus:bg-white focus:ring-4 focus:ring-sky-100"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Role / Specialization *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Physiotherapist or Senior Stylist"
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#0EA5E9] focus:bg-white focus:ring-4 focus:ring-sky-100"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Work Email *
                </label>
                <input
                  type="email"
                  required
                  placeholder="staff@mybusiness.co.za"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#0EA5E9] focus:bg-white focus:ring-4 focus:ring-sky-100"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Phone Number
                </label>
                <input
                  type="tel"
                  placeholder="+27 82 000 0000"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#0EA5E9] focus:bg-white focus:ring-4 focus:ring-sky-100"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-3">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                    Assign services
                  </label>
                  <span className="text-xs font-medium text-slate-500">{formServiceIds.length} selected</span>
                </div>
                {services.length === 0 ? (
                  <p className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                    No services are available yet. You can assign services later from the service editor.
                  </p>
                ) : services.length === 1 ? (
                  <label className="mt-1.5 flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-sm hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={formServiceIds.includes(services[0]!.id)}
                      onChange={() => setFormServiceIds((current) => current.includes(services[0]!.id) ? [] : [services[0]!.id])}
                      className="h-4 w-4 rounded border-slate-300 text-[#0EA5E9] focus:ring-[#0EA5E9]"
                    />
                    <span className="font-medium text-slate-800">{services[0]!.name}</span>
                  </label>
                ) : (
                  <div className="relative mt-1.5">
                    <button
                      type="button"
                      aria-expanded={inviteServicesOpen}
                      onClick={() => setInviteServicesOpen((open) => !open)}
                      className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-left text-sm text-slate-800 hover:border-[#0EA5E9]"
                    >
                      <span className="truncate">
                        {formServiceIds.length === 0
                          ? "Select services for this staff member"
                          : services.filter((service) => formServiceIds.includes(service.id)).map((service) => service.name).join(", ")}
                      </span>
                      <span aria-hidden="true" className="ml-3 text-slate-500">{inviteServicesOpen ? "▴" : "▾"}</span>
                    </button>
                    {inviteServicesOpen && (
                      <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
                        {services.map((service) => (
                          <label key={service.id} className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm hover:bg-slate-50">
                            <input
                              type="checkbox"
                              checked={formServiceIds.includes(service.id)}
                              onChange={() => setFormServiceIds((current) => current.includes(service.id)
                                ? current.filter((id) => id !== service.id)
                                : [...current, service.id])}
                              className="h-4 w-4 rounded border-slate-300 text-[#0EA5E9] focus:ring-[#0EA5E9]"
                            />
                            <span className="font-medium text-slate-800">{service.name}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#38BDF8] px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:shadow-md hover:brightness-105 disabled:opacity-50"
                >
                  {isSubmitting ? "Sending invitation..." : "Send invitation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {calendarStaff && <Dialog open onOpenChange={open => { if (!open) setCalendarStaff(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader><DialogTitle>{calendarStaff.name}’s diary</DialogTitle><DialogDescription>Weekly appointments · SAST</DialogDescription></DialogHeader>
          <Button asChild variant="outline" className="w-fit"><Link to={`/dashboard/business/staff/${encodeURIComponent(calendarStaff.id)}`}>Manage hours and services</Link></Button>
          <BusinessStaffCalendar key={calendarStaff.id} staffId={calendarStaff.id} />
        </DialogContent>
      </Dialog>}
    </div>
  );
}
