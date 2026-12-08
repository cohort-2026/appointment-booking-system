import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { Star } from "lucide-react";
import { fetchReviewRequest, submitReviewRequest } from "../../services/bookings";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { Textarea } from "../../components/ui/textarea";
import { Skeleton } from "../../components/ui/skeleton";
import { formatSast } from "../../lib/bookingTime";
import { ApiError } from "../../services/api";

type Details = { id: string; service: string; provider: string; startsAt: string };

export default function ReviewRequest() {
  const { token = "" } = useParams();
  return <ReviewRequestForm key={token} token={token} />;
}

function ReviewRequestForm({ token }: { token: string }) {
  const [details, setDetails] = useState<Details | null>(null);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [canRetry, setCanRetry] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [alreadyReviewed, setAlreadyReviewed] = useState(false);
  const submitting = useRef(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true); setLoadError(null);
    void fetchReviewRequest(token).then(response => { if (active) setDetails(response.appointment); })
      .catch(reason => {
        if (!active) return;
        if (reason instanceof ApiError && reason.status === 409) { setAlreadyReviewed(true); return; }
        setCanRetry(!(reason instanceof ApiError) || reason.status >= 500 || reason.status === 429);
        setLoadError(reason instanceof ApiError ? reason.message : "Couldn't load this review. Try again.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, retry]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || expired || Array.from(comment).length > 500) return;
    submitting.current = true;
    setBusy(true); setSubmitError(null);
    try { await submitReviewRequest(token, { rating, comment }); setSubmitted(true); }
    catch (reason) {
      if (reason instanceof ApiError && reason.status === 409) setAlreadyReviewed(true);
      else {
        setExpired(reason instanceof ApiError && reason.status === 410);
        setSubmitError(reason instanceof ApiError ? reason.message : "Couldn't submit your review. Try again.");
      }
    }
    finally { submitting.current = false; setBusy(false); }
  }

  return <main className="mx-auto max-w-xl px-4 py-10 sm:py-16">
    <Card className="gap-0 overflow-hidden rounded-lg py-0 shadow-sm"><div className="h-1.5 bg-primary" />
      {loading ? <CardContent className="space-y-4 p-6" role="status" aria-label="Loading review request"><Skeleton className="h-6 w-48" /><Skeleton className="h-4 w-64" /><Skeleton className="h-32 w-full" /></CardContent>
        : loadError ? <CardContent className="p-6"><h1 className="font-heading text-xl font-bold">Review unavailable</h1><p role="alert" className="mt-3 text-sm text-rose-700">{loadError}</p>{canRetry && <Button type="button" variant="outline" className="mt-4" onClick={() => setRetry(value => value + 1)}>Retry</Button>}</CardContent>
          : alreadyReviewed ? <CardContent className="p-8 text-center"><h1 className="font-heading text-xl font-bold">Review already submitted</h1><Button asChild variant="outline" className="mt-4"><Link to="/dashboard/customer/appointments">My appointments</Link></Button></CardContent>
          : submitted ? <CardContent className="p-8 text-center"><Star className="mx-auto size-8 fill-amber-400 text-amber-500" /><h1 className="mt-3 font-heading text-xl font-bold">Thank you for your review</h1><p className="mt-2 text-sm text-muted-foreground">Your feedback has been saved.</p></CardContent>
            : details && <>
              <CardHeader className="border-b border-slate-100 bg-sky-50/50 p-6"><CardTitle>Share your experience</CardTitle><p className="text-sm text-muted-foreground">{details.service} with {details.provider}</p><p className="text-xs text-muted-foreground">{formatSast(details.startsAt)}</p></CardHeader>
              <CardContent className="p-6"><form onSubmit={submit} className="space-y-5"><fieldset disabled={busy}><legend className="mb-2 text-sm font-semibold">Your rating</legend><div className="flex gap-2">{[1, 2, 3, 4, 5].map(value => <button key={value} type="button" aria-label={`${value} star${value === 1 ? "" : "s"}`} aria-pressed={rating === value} onClick={() => setRating(value)} className="rounded p-1 focus-visible:outline-2 focus-visible:outline-primary"><Star className={`size-7 ${value <= rating ? "fill-amber-400 text-amber-500" : "text-slate-300"}`} aria-hidden="true" /></button>)}</div></fieldset>
                <label className="block text-sm font-medium">Comment (optional)<Textarea rows={4} maxLength={500} value={comment} disabled={busy} onChange={event => setComment(event.target.value)} placeholder="What stood out about your visit?" /><span className="mt-1 block text-right text-xs text-muted-foreground">{Array.from(comment).length}/500</span></label>
                {submitError && <p role="alert" className="text-sm text-rose-700">{submitError}</p>}
                {expired && <Link to="/dashboard/customer/appointments" className="text-sm font-semibold text-sky-700 underline">My appointments</Link>}
                <Button type="submit" disabled={busy || expired || Array.from(comment).length > 500} className="w-full">{busy ? "Submitting…" : "Submit review"}</Button>
              </form></CardContent>
            </>}
    </Card>
  </main>;
}
