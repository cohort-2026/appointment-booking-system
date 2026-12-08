import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { useAuth } from "../../../hooks/useAuth";
import { apiFetch } from "../../../services/api";
import { ErrorState } from "../../../components/ui/error-state";
import { Input } from "../../../components/ui/input";
import { Button } from "../../../components/ui/button";
import { sastDate } from "../../../lib/bookingTime";
import SetupReadinessPanel from "../../../components/setup/SetupReadinessPanel";


// --- Reusable Vector Icons ---
const Icons = {
  MapPin: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  ),
  Clock: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  ),
  ArrowUpRight: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
      <line x1="7" y1="17" x2="17" y2="7" />
      <polyline points="7 7 17 7 17 17" />
    </svg>
  ),
};

type BusinessProfile = {
  id: string;
  name: string;
  category: string;
  staffSize: string;
  email: string;
  phone: string;
  address: string;
  description: string;
};

type BusinessAvailability = {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  active: boolean;
};

const WEEKDAYS = [
  { dayOfWeek: 1, label: "Monday" },
  { dayOfWeek: 2, label: "Tuesday" },
  { dayOfWeek: 3, label: "Wednesday" },
  { dayOfWeek: 4, label: "Thursday" },
  { dayOfWeek: 5, label: "Friday" },
  { dayOfWeek: 6, label: "Saturday" },
  { dayOfWeek: 0, label: "Sunday" },
];



const CATEGORIES = [
  "Salon / Spa",
  "Clinic / Wellness",
  "Barber & Grooming",
  "Fitness Studio",
  "Home & Trade Services",
  "Education & Training",
  "Other",
];

const EMPTY_PROFILE: BusinessProfile = { id: "", name: "", category: "", staffSize: "", email: "", phone: "", address: "", description: "" };

export default function BusinessProfilePage() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  const [profile, setProfile] = useState<BusinessProfile>(EMPTY_PROFILE);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [fetching, setFetching] = useState(true);
  const [saving, setSaving] = useState(false);
  const [availability, setAvailability] = useState<BusinessAvailability[]>([]);
  const [savingAvailability, setSavingAvailability] = useState(false);

  // Form Fields
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Clinic / Wellness");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [description, setDescription] = useState("");

  const populateForm = (data: BusinessProfile) => {
    setName(data.name);
    setCategory(data.category);
    setEmail(data.email);
    setPhone(data.phone);
    setAddress(data.address);
    setDescription(data.description);
  };

  useEffect(() => {
    if (!user) return;

    if (user.role !== "BUSINESS_OWNER") {
      navigate("/login", { replace: true });
      return;
    }

    const loadProfile = async () => {
      setFetching(true);
      setLoadError(null);
      try {
        const [profileResponse, availabilityResponse] = await Promise.all([
          apiFetch<{
            success: boolean;
            profile?: Partial<BusinessProfile>;
          }>("/business/profile"),
          apiFetch<{ success: boolean; availability: BusinessAvailability[] }>("/business/availability"),
        ]);

        if (profileResponse.profile) {
          const loaded: BusinessProfile = {
            id: profileResponse.profile.id || EMPTY_PROFILE.id,
            name: profileResponse.profile.name || EMPTY_PROFILE.name,
            category: profileResponse.profile.category || EMPTY_PROFILE.category,
            staffSize: profileResponse.profile.staffSize || EMPTY_PROFILE.staffSize,
            email: profileResponse.profile.email || EMPTY_PROFILE.email,
            phone: profileResponse.profile.phone || EMPTY_PROFILE.phone,
            address: profileResponse.profile.address || EMPTY_PROFILE.address,
            description: profileResponse.profile.description || EMPTY_PROFILE.description,
          };
          setProfile(loaded);
          populateForm(loaded);
        } else {
          throw new Error("Business profile was not returned.");
        }
        setAvailability(availabilityResponse.availability ?? []);
      } catch (err) {
        console.warn("Could not load profile from backend:", err);
        toast.error(err instanceof Error ? err.message : "Could not load business settings.");
        setLoadError(err instanceof Error ? err.message : "Could not load business settings.");
      } finally {
        setFetching(false);
      }
    };

    void loadProfile();
  }, [user, navigate, reload]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();

    if (!name.trim()) {
      toast.error("Business name is required.");
      return;
    }

    setSaving(true);
    const updated: BusinessProfile = {
      ...profile,
      name: name.trim(),
      category,
      email: email.trim(),
      phone: phone.trim(),
      address: address.trim(),
      description: description.trim(),
    };

    try {
      await apiFetch("/business/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name: updated.name,
          category: updated.category,
          staffSize: updated.staffSize,
          email: updated.email,
          phone: updated.phone,
          address: updated.address,
          description: updated.description,
        }),
      });

      setProfile(updated);
      toast.success("Business profile updated successfully!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAvailability = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingAvailability(true);
    try {
      const response = await apiFetch<{ success: boolean; availability: BusinessAvailability[] }>(
        "/business/availability",
        { method: "PUT", body: JSON.stringify({ availability }) },
      );
      setAvailability(response.availability);
      toast.success("Business hours saved.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save business hours.");
    } finally {
      setSavingAvailability(false);
    }
  };

  const replaceDay = (dayOfWeek: number, intervals: BusinessAvailability[]) => {
    setAvailability(current => [...current.filter(day => day.dayOfWeek !== dayOfWeek), ...intervals]);
  };
  const businessHoursSummary = WEEKDAYS.map(({ dayOfWeek, label }) => {
    const intervals = availability.filter(day => day.dayOfWeek === dayOfWeek && day.active);
    return intervals.length ? `${label.slice(0, 3)} ${intervals.map(day => `${day.startTime}–${day.endTime}`).join(", ")}` : null;
  }).filter(Boolean).join(" · ");
  const now = new Date();
  const today = new Date(`${sastDate(now)}T00:00:00Z`).getUTCDay();
  const currentTime = new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const businessOpenNow = availability.some(day => day.dayOfWeek === today && day.active && currentTime >= day.startTime && currentTime < day.endTime);

  // Non-blocking guard
  if (loading || !user) {
    return null;
  }

  if (loadError) return <ErrorState message={loadError} onRetry={() => setReload(value => value + 1)} />;

  return (
    <div className="text-foreground">
      <div>
        <div className="space-y-6">
          <div><p className="text-xs font-semibold uppercase tracking-widest text-sky-700">Business account</p><h1 className="mt-2 font-heading text-3xl font-bold tracking-tight">Business settings</h1><p className="mt-2 text-sm text-muted-foreground">Your public profile and opening hours.</p></div>
          <div className="mb-6">
            <SetupReadinessPanel kind="business" />
          </div>
          <div className="grid gap-8 lg:grid-cols-3">
            {/* Left 2 Columns: Edit Form (With Skeletons) */}
            <div className="lg:col-span-2">
              <form onSubmit={handleSave} className="space-y-6">
                {/* General Business Info Card */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                  <h2 className="text-lg font-bold text-slate-900">General Information</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Basic information presented to clients searching the platform directory.
                  </p>

                  <div className="mt-6 space-y-5">
                    {fetching ? (
                      <div className="space-y-4 animate-pulse">
                        <div className="h-10 w-full rounded-xl bg-slate-200" />
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="h-10 rounded-xl bg-slate-200" />
                          <div className="h-10 rounded-xl bg-slate-200" />
                        </div>
                        <div className="h-24 w-full rounded-xl bg-slate-200" />
                      </div>
                    ) : (
                      <>
                        <div>
                          <label className="block text-sm font-medium text-slate-700">
                            Business Name *
                          </label>
                          <input
                            type="text"
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="e.g. Apex Wellness Center"
                            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#0EA5E9] focus:bg-white focus:ring-4 focus:ring-sky-100 sm:text-sm"
                          />
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                          <div>
                            <label className="block text-sm font-medium text-slate-700">
                              Primary Category
                            </label>
                            <select
                              value={category}
                              onChange={(e) => setCategory(e.target.value)}
                              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#0EA5E9] focus:bg-white focus:ring-4 focus:ring-sky-100 sm:text-sm"
                            >
                              <option value="">Select a category</option>
                              {category && !CATEGORIES.includes(category) && <option value={category}>{category}</option>}
                              {CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                          </div>
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-slate-700">
                            About Your Business / Bio
                          </label>
                          <textarea
                            rows={4}
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="Brief summary of your establishment and specialties..."
                            className="mt-1.5 w-full resize-none rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#0EA5E9] focus:bg-white focus:ring-4 focus:ring-sky-100 sm:text-sm"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Location & Contact Info Card */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                  <h2 className="text-lg font-bold text-slate-900">Location &amp; Contact Details</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Direct channels for client inquiries and studio navigation.
                  </p>

                  <div className="mt-6 space-y-5">
                    {fetching ? (
                      <div className="space-y-4 animate-pulse">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="h-10 rounded-xl bg-slate-200" />
                          <div className="h-10 rounded-xl bg-slate-200" />
                        </div>
                        <div className="h-10 w-full rounded-xl bg-slate-200" />
                      </div>
                    ) : (
                      <>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div>
                            <label className="block text-sm font-medium text-slate-700">
                              Public Phone
                            </label>
                            <input
                              type="tel"
                              value={phone}
                              onChange={(e) => setPhone(e.target.value)}
                              placeholder="+27 10 000 0000"
                              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#0EA5E9] focus:bg-white focus:ring-4 focus:ring-sky-100 sm:text-sm"
                            />
                          </div>

                          <div>
                            <label className="block text-sm font-medium text-slate-700">
                              Public Inquiry Email
                            </label>
                            <input
                              type="email"
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              placeholder="info@mybusiness.co.za"
                              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#0EA5E9] focus:bg-white focus:ring-4 focus:ring-sky-100 sm:text-sm"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-slate-700">
                            Physical Address
                          </label>
                          <input
                            type="text"
                            value={address}
                            onChange={(e) => setAddress(e.target.value)}
                            placeholder="Suite 101, 14 Church Street, Pretoria"
                            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-2.5 text-sm text-slate-800 outline-none transition focus:border-[#0EA5E9] focus:bg-white focus:ring-4 focus:ring-sky-100 sm:text-sm"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Save Button */}
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={saving || fetching}
                    className="rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#38BDF8] px-8 py-3 text-xs font-semibold text-white shadow-sm transition hover:shadow-md hover:brightness-105 disabled:opacity-50 sm:text-sm"
                  >
                    {saving ? "Saving Changes..." : "Save Profile Changes"}
                  </button>
                </div>
              </form>

              <form onSubmit={handleSaveAvailability} className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">Business hours</h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Set your recurring public opening hours. Individual staff schedules can be narrower.
                    </p>
                  </div>
                  <span className="text-xs font-medium text-slate-500">SAST</span>
                </div>

                {fetching ? (
                  <div className="mt-6 animate-pulse space-y-3" role="status" aria-label="Loading business availability">
                    {WEEKDAYS.map(({ dayOfWeek }) => <div key={dayOfWeek} className="h-11 rounded-lg bg-slate-100" />)}
                  </div>
                ) : (
                  <div className="mt-5 divide-y divide-slate-100">
                    {WEEKDAYS.map(({ dayOfWeek, label }) => {
                      const intervals = availability.filter(day => day.dayOfWeek === dayOfWeek && day.active);
                      return <fieldset key={dayOfWeek} disabled={savingAvailability} className="space-y-3 py-4">
                        <label className="flex items-center gap-2 text-sm font-semibold">
                          <input type="checkbox" aria-label={`${label} open`} checked={intervals.length > 0}
                            onChange={event => replaceDay(dayOfWeek, event.target.checked ? [{ dayOfWeek, startTime: "09:00", endTime: "17:00", active: true }] : [])} />{label}
                        </label>
                        {!intervals.length && <p className="text-sm text-muted-foreground">Closed</p>}
                        {intervals.map((interval, index) => <div key={index} className="flex flex-wrap items-end gap-2">
                          <label className="text-xs font-medium">From<Input type="time" required aria-label={`${label} interval ${index + 1} opening time`} value={interval.startTime}
                            onChange={event => replaceDay(dayOfWeek, intervals.map((day, i) => i === index ? { ...day, startTime: event.target.value } : day))} className="mt-1 w-32" /></label>
                          <label className="text-xs font-medium">Until<Input type="time" required aria-label={`${label} interval ${index + 1} closing time`} value={interval.endTime}
                            onChange={event => replaceDay(dayOfWeek, intervals.map((day, i) => i === index ? { ...day, endTime: event.target.value } : day))} className="mt-1 w-32" /></label>
                          <Button type="button" variant="ghost" aria-label={`Remove ${label} interval ${index + 1}`} onClick={() => replaceDay(dayOfWeek, intervals.filter((_, i) => i !== index))}>Remove</Button>
                        </div>)}
                        <Button type="button" variant="outline" size="sm" aria-label={`Add ${label} interval`} onClick={() => replaceDay(dayOfWeek, [...intervals, { dayOfWeek, startTime: "", endTime: "", active: true }])}>Add interval</Button>
                      </fieldset>;
                    })}
                  </div>
                )}

                <div className="mt-5 flex justify-end border-t border-slate-100 pt-4">
                  <button
                    type="submit"
                    disabled={savingAvailability || fetching}
                    className="rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#38BDF8] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:brightness-105 disabled:opacity-50"
                  >
                    {savingAvailability ? "Saving hours..." : "Save Business Hours"}
                  </button>
                </div>
              </form>
            </div>

            {/* Right Column: Public profile preview & Account Ownership */}
            <div className="space-y-6">
              {/* Live Preview Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Public profile preview
                  </span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${businessOpenNow ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                    {businessOpenNow ? "Open" : "Closed"}
                  </span>
                </div>

                {fetching ? (
                  <div className="mt-4 space-y-4 animate-pulse">
                    <div className="flex items-center gap-3">
                      <div className="h-12 w-12 rounded-xl bg-slate-200" />
                      <div className="space-y-1.5">
                        <div className="h-4 w-28 rounded bg-slate-200" />
                        <div className="h-3 w-20 rounded bg-slate-100" />
                      </div>
                    </div>
                    <div className="h-12 w-full rounded-xl bg-slate-100" />
                  </div>
                ) : (
                  <>
                    <div className="mt-4 flex items-start gap-3.5">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#1E293B] to-[#0F172A] text-base font-bold text-sky-400 shadow-xs">
                        {name
                          ? name
                              .split(" ")
                              .map((w) => w[0])
                              .join("")
                              .slice(0, 2)
                          : "AP"}
                      </div>

                      <div>
                        <h3 className="font-bold text-slate-900 text-base">{name || "Business Name"}</h3>
                        <p className="text-xs font-semibold text-[#0EA5E9]">{category}</p>
                        <p className="mt-1 text-xs text-slate-500 line-clamp-2">
                          {description || "No description provided yet."}
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 border-t border-slate-100 pt-3 text-xs text-slate-500 space-y-2">
                      <p className="flex items-center gap-2">
                        <span className="text-slate-400"><Icons.MapPin /></span>
                        <span className="truncate">{address || "Address not provided"}</span>
                      </p>
                      <p className="flex items-center gap-2">
                        <span className="text-slate-400"><Icons.Clock /></span>
                        <span>{businessHoursSummary || "Hours not set"}</span>
                      </p>
                    </div>

                    <Link
                      to="/providers"
                      className="mt-5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                    >
                      <span>View Public Listing</span>
                      <Icons.ArrowUpRight />
                    </Link>
                  </>
                )}
              </div>

              {/* Account Ownership & Security Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm text-xs text-slate-600 space-y-3">
                <h3 className="font-bold text-slate-900 text-sm">Account Administration</h3>
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <span className="text-slate-400">Account Owner</span>
                  <span className="font-semibold text-slate-800">
                    {user.firstName} {user.lastName ?? ""}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-100 pb-2">
                  <span className="text-slate-400">Owner Login Email</span>
                  <span className="font-semibold text-slate-800">{user.email}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Role Authority</span>
                  <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-bold text-sky-800">
                    BUSINESS_OWNER
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}