import { useEffect, useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import { fetchStaffProfile, updateStaffProfile, type StaffProfile as StaffProfileData } from "../../../services/staff";
import { useAuth } from "../../../hooks/useAuth";
import { Button } from "../../../components/ui/button";
import { Card, CardContent } from "../../../components/ui/card";
import { Input } from "../../../components/ui/input";
import { Skeleton } from "../../../components/ui/skeleton";
import { ErrorState } from "../../../components/ui/error-state";

export default function StaffProfile() {
  const { user, updateUser } = useAuth();
  const [profile, setProfile] = useState<StaffProfileData | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    void fetchStaffProfile().then(({ profile: data }) => {
      if (!active) return;
      setProfile(data); setFirstName(data.firstName); setLastName(data.lastName ?? ""); setPhone(data.phone ?? "");
    }).catch((failure: unknown) => { if (active) setLoadError(failure instanceof Error ? failure.message : "Unable to load your profile."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reload]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError(null);
    try {
      const { profile: saved } = await updateStaffProfile({ firstName: firstName.trim(), lastName: lastName.trim() || null, phone: phone.trim() || null });
      setProfile(saved); setFirstName(saved.firstName); setLastName(saved.lastName ?? ""); setPhone(saved.phone ?? "");
      if (user) updateUser({ ...user, firstName: saved.firstName, lastName: saved.lastName, phone: saved.phone });
      toast.success("Profile saved.");
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Unable to update your profile."); }
    finally { setSaving(false); }
  }

  if (loading) return <div role="status" aria-label="Loading profile"><Skeleton className="h-72 w-full" /></div>;
  if (loadError || !profile) return <ErrorState message={loadError ?? "Unable to load your profile."} onRetry={() => setReload(value => value + 1)} />;

  return <div className="mx-auto max-w-4xl space-y-6">
    <div><p className="text-xs font-semibold uppercase tracking-widest text-sky-700">Staff account</p><h1 className="mt-2 font-heading text-3xl font-bold tracking-tight">My profile</h1><p className="mt-2 text-sm text-muted-foreground">Your personal details and account information.</p></div>
    <Card className="gap-0 py-0 shadow-sm">
      <div className="flex items-center gap-4 border-b border-border bg-gradient-to-r from-sky-50 to-white p-6">
        <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-sky-400 to-sky-600 text-lg font-bold text-white">{[profile.firstName, profile.lastName].filter(Boolean).map(part => part![0]).join("").slice(0, 2)}</span>
        <div className="min-w-0"><h2 className="break-words font-heading text-xl font-semibold">{profile.firstName} {profile.lastName}</h2><p className="mt-1 text-sm text-muted-foreground">{profile.title ?? "Team member"} · {profile.businessName}</p></div>
      </div>
      <CardContent className="p-6">
        <form onSubmit={save} className="space-y-5">
          <fieldset disabled={saving} className="grid gap-5 sm:grid-cols-2">
            <label className="text-sm font-medium">First name<Input required maxLength={50} value={firstName} onChange={event => setFirstName(event.target.value)} className="mt-2" /></label>
            <label className="text-sm font-medium">Last name<Input maxLength={80} value={lastName} onChange={event => setLastName(event.target.value)} className="mt-2" /></label>
            <label className="text-sm font-medium">Email<Input type="email" value={profile.email} readOnly aria-readonly="true" className="mt-2 bg-muted text-muted-foreground" /></label>
            <label className="text-sm font-medium">Phone<Input type="tel" maxLength={30} value={phone} onChange={event => setPhone(event.target.value)} placeholder="+27 82 000 0000" className="mt-2" /></label>
          </fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end border-t border-border pt-4"><Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save profile"}</Button></div>
        </form>
      </CardContent>
    </Card>
  </div>;
}
