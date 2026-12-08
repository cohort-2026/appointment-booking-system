import { useEffect, useState, type FormEvent } from "react";
import { Check, Eye, EyeOff, Star } from "lucide-react";
import { apiFetch } from "../../services/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

type Kind = "provider" | "business" | "admin";
type Review = {
  id: string; rating: number; comment: string | null; ownerReply: string | null; repliedAt: string | null;
  hidden: boolean; hiddenReason: string | null; createdAt: string;
  appointment: { id: string; scheduledStart: string; service: { name: string }; customer: { firstName: string; lastName: string | null } };
};

export default function ReviewManagementPage({ kind }: { kind: Kind }) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<{ page: number; totalPages: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const base = kind === "admin" ? `/admin/reviews?page=${page}&pageSize=20` : `/reviews/${kind}`;
  const title = kind === "admin" ? "Review moderation" : "Customer reviews";

  useEffect(() => {
    let active = true;
    setLoading(true); setLoadError(null);
    void apiFetch<{ reviews: Review[]; pagination?: { page: number; totalPages: number } }>(base).then(response => {
      if (active) {
        if (kind === "admin" && response.pagination && page > Math.max(1, response.pagination.totalPages)) {
          active = false; setPage(Math.max(1, response.pagination.totalPages)); return;
        }
        setReviews(response.reviews); setPagination(response.pagination ?? null); setError(null);
      }
    }).catch(reason => {
      if (active) setLoadError(reason instanceof Error ? reason.message : "Unable to load reviews.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [base, kind, page, retry]);

  async function saveReply(review: Review, event: FormEvent) {
    event.preventDefault();
    const reply = (drafts[review.id] ?? review.ownerReply ?? "").trim();
    if (!reply || busy) return;
    setBusy(review.id); setError(null);
    try {
      const result = await apiFetch<{ review: { ownerReply: string; repliedAt: string } }>(`/reviews/${kind}/${encodeURIComponent(review.id)}/reply`, {
        method: "PATCH", body: JSON.stringify({ reply }),
      });
      setReviews(current => current.map(item => item.id === review.id ? { ...item, ...result.review } : item));
      setDrafts(current => ({ ...current, [review.id]: result.review.ownerReply }));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to save reply."); }
    finally { setBusy(null); }
  }

  async function moderate(review: Review) {
    if (busy !== null) return;
    const hidden = !review.hidden;
    const reason = reasons[review.id]?.trim() ?? "";
    if (hidden && !reason) { setError("Add a moderation reason before hiding a review."); return; }
    setBusy(review.id); setError(null);
    try {
      const result = await apiFetch<{ review: Pick<Review, "hidden" | "hiddenReason"> }>(`/admin/reviews/${encodeURIComponent(review.id)}/moderation`, {
        method: "PATCH", body: JSON.stringify({ hidden, reason: hidden ? reason : undefined }),
      });
      setReviews(current => current.map(item => item.id === review.id ? { ...item, ...result.review } : item));
      setReasons(current => ({ ...current, [review.id]: "" }));
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Unable to moderate review."); }
    finally { setBusy(null); }
  }

  return <div className="space-y-6">
    <header><h1 className="text-2xl font-bold tracking-tight text-slate-950">{title}</h1></header>
    {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
    <Card className="gap-0 overflow-hidden rounded-lg py-0 shadow-sm"><div className="h-1.5 bg-primary" /><CardHeader className="border-b border-slate-100 bg-sky-50/50"><CardTitle>Reviews</CardTitle></CardHeader>
      {loading ? <CardContent className="space-y-4 p-5" role="status" aria-label="Loading reviews">{[0, 1, 2].map(item => <Skeleton key={item} className="h-32 w-full" />)}</CardContent>
        : loadError ? <CardContent className="p-6"><p role="alert" className="text-sm text-red-800">{loadError}</p><Button type="button" variant="outline" className="mt-3" onClick={() => setRetry(value => value + 1)}>Retry</Button></CardContent>
        : reviews.length === 0 ? <CardContent className="p-10 text-center text-sm text-muted-foreground">No reviews yet.</CardContent>
        : <CardContent className="space-y-4 p-5">{reviews.map(review => <article key={review.id} className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-1 text-amber-600" aria-label={`${review.rating} out of 5 stars`}>{Array.from({ length: review.rating }, (_, index) => <Star key={index} className="size-4 fill-current" aria-hidden="true" />)}</div><h2 className="mt-2 font-semibold text-slate-900">{review.appointment.customer.firstName} {review.appointment.customer.lastName ?? ""}</h2><p className="text-sm text-slate-500">{review.appointment.service.name} · {new Date(review.appointment.scheduledStart).toLocaleDateString("en-ZA", { dateStyle: "medium", timeZone: "Africa/Johannesburg" })}</p></div><span className={`rounded-md px-2 py-1 text-xs font-semibold ${review.hidden ? "bg-slate-100 text-slate-600" : "bg-emerald-50 text-emerald-700"}`}>{review.hidden ? "Hidden" : "Public"}</span></div>
          {review.comment && <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{review.comment}</p>}
          {review.hidden && review.hiddenReason && <p className="mt-2 text-xs text-slate-500">Moderation reason: {review.hiddenReason}</p>}
          {kind !== "admin" ? <form onSubmit={event => void saveReply(review, event)} className="mt-4 space-y-2 border-t border-slate-100 pt-4"><label className="block text-xs font-semibold text-slate-600">Owner reply<textarea disabled={review.hidden || busy !== null} value={drafts[review.id] ?? review.ownerReply ?? ""} maxLength={500} onChange={event => setDrafts(current => ({ ...current, [review.id]: event.target.value }))} rows={2} className="mt-1.5 w-full rounded-md border border-slate-300 p-2 text-sm" placeholder="Write a public reply" /></label><Button type="submit" size="sm" disabled={review.hidden || busy !== null || !(drafts[review.id] ?? review.ownerReply ?? "").trim()}><Check aria-hidden="true" />{busy === review.id ? "Saving…" : review.ownerReply ? "Update reply" : "Post reply"}</Button>{review.ownerReply && <p className="text-sm text-slate-600"><strong>Your reply:</strong> {review.ownerReply}</p>}</form>
            : <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-end"><label className="flex-1 text-xs font-semibold text-slate-600">Moderation reason{!review.hidden && <textarea value={reasons[review.id] ?? ""} maxLength={500} onChange={event => setReasons(current => ({ ...current, [review.id]: event.target.value }))} rows={2} className="mt-1.5 w-full rounded-md border border-slate-300 p-2 text-sm" placeholder="Required when hiding a review" />}</label><Button type="button" size="sm" variant={review.hidden ? "outline" : "destructive"} disabled={busy !== null} onClick={() => void moderate(review)}>{review.hidden ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}{busy === review.id ? "Saving…" : review.hidden ? "Restore" : "Hide"}</Button></div>}
        </article>)}</CardContent>}
    </Card>
    {!loading && !loadError && pagination && pagination.totalPages > 1 && <nav aria-label="Review pages" className="flex items-center justify-between gap-3">
      <Button type="button" variant="outline" disabled={page <= 1 || busy !== null} onClick={() => setPage(value => value - 1)}>Previous</Button>
      <span className="text-sm text-muted-foreground">Page {pagination.page} of {pagination.totalPages}</span>
      <Button type="button" variant="outline" disabled={page >= pagination.totalPages || busy !== null} onClick={() => setPage(value => value + 1)}>Next</Button>
    </nav>}
  </div>;
}
