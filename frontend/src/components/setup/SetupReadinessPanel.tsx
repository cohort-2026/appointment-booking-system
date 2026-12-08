import { useEffect, useState, type FormEvent } from "react";
import { Check, Circle, Copy, ExternalLink, Link2 } from "lucide-react";
import toast from "react-hot-toast";
import { Link } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { apiFetch } from "../../services/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type OwnerKind = "provider" | "business";
type ReadinessResponse = {
  success: boolean;
  slug: string;
  canChangeSlug: boolean;
  readiness: {
    completedCount: number;
    totalCount: number;
    complete: boolean;
    items: Array<{ key: string; label: string; complete: boolean; href: string | null }>;
  };
};

export default function SetupReadinessPanel({ kind }: { kind: OwnerKind }) {
  const [data, setData] = useState<ReadinessResponse | null>(null);
  const [slug, setSlug] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const endpoint = kind === "provider" ? "/provider" : "/business";
  const publicUrl = data ? `${window.location.origin}/providers/${kind === "provider" ? "sole" : "business"}:${data.slug}` : "";

  useEffect(() => {
    let active = true;
    void apiFetch<ReadinessResponse>(`${endpoint}/setup-readiness`)
      .then(result => { if (active) { setData(result); setSlug(result.slug); } })
      .catch(error => { if (active) toast.error(error instanceof Error ? error.message : "Unable to load setup readiness."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [endpoint]);

  async function saveSlug(event: FormEvent) {
    event.preventDefault();
    if (!data || saving) return;
    setSaving(true);
    try {
      const result = await apiFetch<{ success: boolean; slug: string; canChangeSlug: boolean }>(`${endpoint}/public-link`, {
        method: "PATCH", body: JSON.stringify({ slug }),
      });
      setData(current => current ? { ...current, slug: result.slug, canChangeSlug: result.canChangeSlug } : current);
      setSlug(result.slug);
      toast.success("Public link updated.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to update public link.");
    } finally { setSaving(false); }
  }

  async function copyLink() {
    try { await navigator.clipboard.writeText(publicUrl); toast.success("Public link copied."); }
    catch { toast.error("Could not copy the link. Select and copy it instead."); }
  }

  return (
    <Card className="gap-0 rounded-lg py-0 shadow-sm">
      <CardHeader className="border-b border-slate-100 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div><CardTitle className="flex items-center gap-2 text-base"><Link2 className="size-4 text-sky-700" aria-hidden="true" />Setup readiness</CardTitle><p className="mt-1 text-sm text-muted-foreground">{loading ? "Checking your public profile…" : data ? `${data.readiness.completedCount} of ${data.readiness.totalCount} setup steps complete` : "Readiness is unavailable."}</p></div>
          {data && <span className="text-sm font-semibold tabular-nums text-slate-600">{Math.round(data.readiness.completedCount / data.readiness.totalCount * 100)}%</span>}
        </div>
      </CardHeader>
      <CardContent className="space-y-5 p-5 sm:p-6">
        <p className="text-xs text-muted-foreground">Checks your profile, services and recurring working hours. Available appointment times also depend on bookings, time off and your current plan.</p>
        {data && <>
          <ul className="grid gap-3 sm:grid-cols-2">
            {data.readiness.items.map(item => <li key={item.key} className="flex min-w-0 items-start gap-2 text-sm">
              {item.complete ? <Check className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" /> : <Circle className="mt-0.5 size-4 shrink-0 text-slate-400" aria-hidden="true" />}
              <span className={item.complete ? "text-slate-600" : "font-medium text-slate-900"}>{item.label}</span>
              {!item.complete && item.href && <Link className="ml-auto shrink-0 text-xs font-semibold text-sky-700 hover:underline" to={item.href}>Set up</Link>}
            </li>)}
          </ul>
          <div className="border-t border-slate-100 pt-4">
            <label className="block text-xs font-semibold text-slate-600" htmlFor={`${kind}-public-slug`}>Public link</label>
            {data.canChangeSlug ? <form onSubmit={saveSlug} className="mt-2 flex flex-col gap-2 sm:flex-row">
              <div className="flex min-w-0 flex-1 items-center rounded-md border border-slate-300 bg-white px-3 text-sm"><span className="shrink-0 text-slate-500">/providers/{kind === "provider" ? "sole:" : "business:"}</span><input id={`${kind}-public-slug`} required minLength={3} maxLength={40} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={event => setSlug(event.target.value)} className="min-w-0 flex-1 py-2 outline-none" aria-label="Public link name" /></div>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save link"}</Button>
            </form> : <a className="mt-2 block break-all text-sm font-medium text-sky-800 underline underline-offset-2" href={publicUrl}>{publicUrl}</a>}
            {!data.canChangeSlug && <p className="mt-1 text-xs text-muted-foreground">The public link name has already been changed once.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => void copyLink()}><Copy aria-hidden="true" />Copy link</Button>
              <Button asChild type="button" size="sm" variant="outline"><a href={publicUrl} target="_blank" rel="noreferrer"><ExternalLink aria-hidden="true" />Open profile</a></Button>
              <Button asChild type="button" size="sm" variant="outline"><a href={`https://wa.me/?text=${encodeURIComponent(publicUrl)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a></Button>
            </div>
            <div className="mt-4 flex items-center gap-4 border-t border-slate-100 pt-4">
              <div className="shrink-0 rounded-md border border-slate-200 bg-white p-2"><QRCodeSVG value={publicUrl} size={112} level="M" title="QR code for public profile" /></div>
              <p className="max-w-xs text-sm text-muted-foreground">Scan to open your public profile and booking page.</p>
            </div>
          </div>
        </>}
      </CardContent>
    </Card>
  );
}
