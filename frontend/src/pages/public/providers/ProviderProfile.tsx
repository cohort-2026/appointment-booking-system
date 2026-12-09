import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { fetchProvider } from "../../../services/providers";
import type { Provider } from "../../../types/providers";
import BookingJourney, {
  BookingSkeleton,
} from "../../../components/booking/BookingJourney";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { KIND_STYLE } from "@/lib/providerKind";
import { cn } from "@/lib/utils";
import { fetchProviderReviews } from "../../../services/bookings";
import { Star } from "lucide-react";

/** Same provider/booking content in the public layout or the existing customer shell. */
export default function ProviderProfile({
  dashboard = false,
}: {
  dashboard?: boolean;
}) {
  const { id } = useParams();
  const [reload, setReload] = useState(0);
  const [reviewRetry, setReviewRetry] = useState(0);
  const reviewKey = JSON.stringify([id, reload, reviewRetry]);
  const [reviews, setReviews] = useState<{ key: string; items: Array<{ id: string; rating: number; comment: string | null; ownerReply?: string | null; createdAt: string; customer: { firstName: string; lastName: string | null } }>; average: number | null; total: number; error: string | null } | null>(null);
  const currentReviews = reviews?.key === reviewKey ? reviews : null;
  const [result, setResult] = useState<{
    id: string;
    provider: Provider | null;
    error: string | null;
  }>({
    id: "",
    provider: null,
    error: null,
  });

  useEffect(() => {
    if (!id) return;

    let active = true;

    void fetchProvider(id)
      .then((provider) => {
        if (active) {
          setResult({ id, provider, error: null });
        }
      })
      .catch((reason) => {
        if (active) {
          setResult({
            id,
            provider: null,
            error:
              reason instanceof Error
                ? reason.message
                : "Unable to load provider",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [id, reload]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    void fetchProviderReviews(id).then(response => { if (active) setReviews({ key: reviewKey, items: response.reviews, average: response.averageRating, total: response.totalReviews, error: null }); })
      .catch(error => { if (active) setReviews({ key: reviewKey, items: [], average: null, total: 0, error: error instanceof Error ? error.message : "Couldn't load reviews." }); });
    return () => { active = false; };
  }, [id, reviewKey]);

  const back = (
    <Link
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-sky-700 hover:underline"
      to={dashboard ? "/dashboard/customer/book" : "/providers"}
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Back to providers
    </Link>
  );

  const provider = result.id === id ? result.provider : null;

  return (
    <div
      className={
        dashboard
          ? "space-y-6"
          : "mx-auto max-w-6xl space-y-7 px-4 py-8 sm:px-6"
      }
    >
      {back}

      {result.id !== id ? (
        <BookingSkeleton />
      ) : !provider ? (
        <Card>
          <CardContent className="p-8">
            <h1 className="font-heading text-xl font-bold">
              Provider unavailable
            </h1>
            <p role="alert" className="my-4 text-sm text-muted-foreground">
              {result.error ?? "This provider is not available."}
            </p>
            <Button
              variant="outline"
              onClick={() => setReload((value) => value + 1)}
            >
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <ProfileHeader provider={provider} />
          <BookingJourney provider={provider} dashboard={dashboard} />
          <Card className="gap-0 overflow-hidden rounded-lg py-0 shadow-sm">
            <div className="h-1.5 bg-primary" />
            <CardContent className="p-5 sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-heading text-xl font-bold">Customer reviews</h2>
                {currentReviews && !currentReviews.error && currentReviews.average !== null && <p className="text-sm text-muted-foreground">{currentReviews.average.toFixed(1)} / 5 · {currentReviews.total} {currentReviews.total === 1 ? "review" : "reviews"}</p>}
              </div>
              {!currentReviews ? <p role="status" className="mt-4 text-sm text-muted-foreground">Loading reviews…</p>
                : currentReviews.error ? <div className="mt-4"><p role="alert" className="text-sm text-rose-700">{currentReviews.error}</p><Button type="button" variant="outline" className="mt-3" onClick={() => setReviewRetry(value => value + 1)}>Retry reviews</Button></div>
                  : currentReviews.items.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No reviews yet.</p>
                    : <div className="mt-4 divide-y divide-slate-100">{currentReviews.items.map(review => <article key={review.id} className="space-y-2 py-4 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold text-slate-900">{review.customer.firstName} {review.customer.lastName ?? ""}</p><div className="flex items-center gap-1" aria-label={`${review.rating} out of 5 stars`}>{Array.from({ length: review.rating }, (_, index) => <Star key={index} className="size-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />)}</div></div>
                      {review.comment && <p className="whitespace-pre-wrap text-sm leading-6 text-slate-600">{review.comment}</p>}
                      {review.ownerReply && <div className="rounded-md bg-sky-50 p-3"><p className="text-xs font-semibold text-sky-900">Provider reply</p><p className="mt-1 whitespace-pre-wrap text-sm text-sky-950">{review.ownerReply}</p></div>}
                    </article>)}</div>}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

function ProfileHeader({ provider }: { provider: Provider }) {
  const kind = KIND_STYLE[provider.kind];
  const isOpen = provider.status === "Open";

  return (
    <Card className="gap-0 overflow-hidden py-0">
      <div className={cn("relative h-32 bg-linear-to-br", kind.header)}>
        <span
          aria-hidden="true"
          className="absolute -right-12 -top-12 size-44 rounded-full bg-white/20"
        />
        <span
          aria-hidden="true"
          className="absolute right-24 top-16 size-14 rounded-full bg-white/10"
        />
      </div>

      <CardContent className="px-6 pb-6 sm:px-8 sm:pb-8">
        <Avatar
          className={cn("-mt-10 size-20 ring-4 ring-card", kind.avatar)}
        >
          <AvatarFallback
            className={cn("font-heading text-xl font-bold", kind.avatar)}
          >
            {provider.initials}
          </AvatarFallback>
        </Avatar>

        <h1 className="mt-4 break-words font-heading text-3xl font-bold tracking-tight">
          {provider.name}
        </h1>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{kind.label}</Badge>
          <Badge variant="outline">{provider.category}</Badge>
          <Badge
            variant="outline"
            className={cn(
              "gap-1.5",
              isOpen
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "bg-secondary text-slate-600",
            )}
          >
            <span
              className={cn(
                "size-1.5 rounded-full",
                isOpen ? "bg-emerald-500" : "bg-slate-400",
              )}
            />
            {provider.status} now
          </Badge>

          <span className="text-sm text-muted-foreground">
            {provider.hours} · SAST
          </span>
        </div>

        {provider.description && (
          <p className="mt-4 max-w-3xl text-sm leading-6 text-muted-foreground">
            {provider.description}
          </p>
        )}

        {provider.status === "Closed" && (
          <p className="mt-3 text-sm text-muted-foreground">
            Closed right now? You can still book an available future
            appointment.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
