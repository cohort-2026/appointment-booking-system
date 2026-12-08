import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { Star } from "lucide-react";
import { fetchReviewRequest, submitReviewRequest } from "../../services/bookings";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { Textarea } from "../../components/ui/textarea";
import { Skeleton } from "../../components/ui/skeleton";
import { formatSast } from "../../lib/bookingTime";

type Details = { id: string; service: string; provider: string; startsAt: string };

export default function ReviewRequest() {
  const { token = "" } = useParams();
  const [details, setDetails] = useState<Details | null>(null);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchReviewRequest(token).then(response => { if (active) setDetails(response.appointment); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "This review link is unavailable."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || Array.from(comment).length > 500) return;
    setBusy(true); setError(null);
    try { await submitReviewRequest(token, { rating, comment }); setSubmitted(true); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Your review could not be submitted."); }
    finally { setBusy(false); }
  }

  return <main className="mx-auto max-w-xl px-4 py-10 sm:py-16">
    <Card className="gap-0 overflow-hidden rounded-lg py-0 shadow-sm"><div className="h-1.5 bg-primary" />
      {loading ? <CardContent className="space-y-4 p-6" role="status" aria-label="Loading review request"><Skeleton className="h-6 w-48" /><Skeleton className="h-4 w-64" /><Skeleton className="h-32 w-full" /></CardContent>
        : error ? <CardContent className="p-6"><h1 className="font-heading text-xl font-bold">Review link unavailable</h1><p role="alert" className="mt-3 text-sm text-rose-700">{error}</p></CardContent>
          : submitted ? <CardContent className="p-8 text-center"><Star className="mx-auto size-8 fill-amber-400 text-amber-500" /><h1 className="mt-3 font-heading text-xl font-bold">Thank you for your review</h1><p className="mt-2 text-sm text-muted-foreground">Your feedback has been saved.</p></CardContent>
            : details && <>
              <CardHeader className="border-b border-slate-100 bg-sky-50/50 p-6"><CardTitle>Share your experience</CardTitle><p className="text-sm text-muted-foreground">{details.service} with {details.provider}</p><p className="text-xs text-muted-foreground">{formatSast(details.startsAt)}</p></CardHeader>
              <CardContent className="p-6"><form onSubmit={submit} className="space-y-5"><fieldset><legend className="mb-2 text-sm font-semibold">Your rating</legend><div className="flex gap-2">{[1, 2, 3, 4, 5].map(value => <button key={value} type="button" aria-label={`${value} star${value === 1 ? "" : "s"}`} aria-pressed={rating === value} onClick={() => setRating(value)} className="rounded p-1 focus-visible:outline-2 focus-visible:outline-primary"><Star className={`size-7 ${value <= rating ? "fill-amber-400 text-amber-500" : "text-slate-300"}`} aria-hidden="true" /></button>)}</div></fieldset>
                <label className="block text-sm font-medium">Comment (optional)<Textarea rows={4} maxLength={500} value={comment} onChange={event => setComment(event.target.value)} placeholder="What stood out about your visit?" /><span className="mt-1 block text-right text-xs text-muted-foreground">{Array.from(comment).length}/500</span></label>
                {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
                <Button type="submit" disabled={busy || Array.from(comment).length > 500} className="w-full">{busy ? "Submitting…" : "Submit review"}</Button>
              </form></CardContent>
            </>}
    </Card>
  </main>;
}
