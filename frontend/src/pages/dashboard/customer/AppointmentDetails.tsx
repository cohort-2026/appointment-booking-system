import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { fetchAppointment, type SavedAppointment } from "../../../services/bookings";
import AppointmentManagement from "../../../components/booking/AppointmentManagement";
import BookingConfirmation from "../../../components/booking/BookingConfirmation";
import { Button } from "../../../components/ui/button";
import { DashboardSkeleton } from "../../../components/dashboard/DashboardSkeleton";

// --- NEW IMPORTS FOR REVIEWS ---
import { ReviewForm } from "../../../components/reviews/ReviewForm";
import { StarRating } from "../../../components/reviews/StarRating";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "../../../components/ui/dialog";
import { Star } from "lucide-react";
// -------------------------------

export default function AppointmentDetails() {
  const { id = "" } = useParams();
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const openReschedule = params.get("action") === "reschedule";
  const [retry, setRetry] = useState(0);
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false);
  const key = `${id}:${retry}`;
  
  const [result, setResult] = useState<{ 
    key: string; 
    data: SavedAppointment | null; 
    error: string | null; 
    notice?: string 
  }>({ key: "", data: null, error: null });

  useEffect(() => {
    let active = true;
    void fetchAppointment(id)
      .then(r => { 
        if (active) setResult({ key, data: r.appointment, error: null }); 
      })
      .catch(e => { 
        if (active) setResult({ key, data: null, error: e instanceof Error ? e.message : "Unable to load appointment" }); 
      });
    return () => { active = false; };
  }, [id, key]);

  // Check if the appointment is completed so we can show the review section
  const isCompleted = result.data?.status === "COMPLETED";
  const review = result.data?.review;

  return (
    <div className="space-y-5">
      <Link className="text-sm font-semibold text-sky-700" to="/dashboard/customer/appointments">
        ← Back to appointments
      </Link>
      
      {result.key !== key ? (
        <DashboardSkeleton detail label="Loading your saved appointment" />
      ) : result.error || !result.data ? (
        <section className="rounded-2xl border bg-white p-6">
          <h1 className="text-xl font-bold">Unable to display appointment</h1>
          <p role="alert" className="my-4">{result.error ?? "Appointment not found"}</p>
          <Button variant="outline" onClick={() => setRetry(n => n + 1)}>Try again</Button>
        </section>
      ) : (
        <>
          {result.notice && (
            <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 font-medium text-emerald-900">
              {result.notice}
            </p>
          )}
          
          <BookingConfirmation appointment={result.data} justBooked={params.get("confirmed") === "1"} />
          
          <AppointmentManagement 
            key={`${id}:${openReschedule}`} 
            appointment={result.data} 
            openReschedule={openReschedule}
            onSaved={(data, notice) => setResult({ key, data, notice, error: null })} 
          />

          {/* --- NEW REVIEW SECTION --- */}
          {isCompleted && (
            <section className="rounded-2xl border bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold mb-4">Your Review</h2>
              
              {review ? (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-sm font-semibold text-slate-700 mb-2">You rated this visit:</p>
                  <StarRating rating={review.rating} readonly />
                  {review.comment && (
                    <p className="mt-3 text-sm text-slate-600 italic">"{review.comment}"</p>
                  )}
                  <Dialog open={reviewDialogOpen} onOpenChange={setReviewDialogOpen}>
                    <DialogTrigger asChild><Button variant="outline" className="mt-4">Edit review</Button></DialogTrigger>
                    <DialogContent>
                      <DialogHeader><DialogTitle>Edit your review</DialogTitle></DialogHeader>
                      <ReviewForm appointmentId={result.data.id} existingReview={review} onSuccess={() => { setReviewDialogOpen(false); setRetry(value => value + 1); }} />
                    </DialogContent>
                  </Dialog>
                </div>
              ) : (
                <div className="text-center py-6">
                  <p className="text-sm text-slate-500 mb-4">How was your visit? Your feedback helps others.</p>
                  <Dialog open={reviewDialogOpen} onOpenChange={setReviewDialogOpen}>
                    <DialogTrigger asChild>
                      <Button className="bg-amber-500 hover:bg-amber-600 text-white">
                        <Star className="mr-2 h-4 w-4" /> Leave a Review
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>How was your visit?</DialogTitle>
                      </DialogHeader>
                      <ReviewForm 
                        appointmentId={result.data.id} 
                        onSuccess={() => { setReviewDialogOpen(false); setRetry(n => n + 1); }}
                      />
                    </DialogContent>
                  </Dialog>
                </div>
              )}
            </section>
          )}
          {/* -------------------------- */}
        </>
      )}
    </div>
  );
}