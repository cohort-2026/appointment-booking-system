// src/components/reviews/ReviewForm.tsx

import { useState } from "react";
import { createReview, updateReview } from "@/services/bookings";
import { StarRating } from "./StarRating";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "react-hot-toast";

interface ReviewFormProps {
  appointmentId: string;
  onSuccess: () => void;
  existingReview?: { id: string; rating: number; comment: string | null };
}

export function ReviewForm({ appointmentId, onSuccess, existingReview }: ReviewFormProps) {
  const [rating, setRating] = useState(existingReview?.rating ?? 5);
  const [comment, setComment] = useState(existingReview?.comment ?? "");
  const [loading, setLoading] = useState(false);
  const commentLength = Array.from(comment).length;
  const commentTooLong = commentLength > 500;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || commentTooLong) return;
    setLoading(true);
    try {
      // Use the clean function instead of raw apiFetch
      if (existingReview) await updateReview(existingReview.id, { rating, comment });
      else await createReview({ appointmentId, rating, comment });
      toast.success(existingReview ? "Your review has been updated." : "Thank you for your review!");
      onSuccess();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to submit review");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="text-sm font-medium text-slate-700 block mb-2">Your Rating</label>
        <StarRating rating={rating} onRatingChange={setRating} />
      </div>
      <div>
        <label htmlFor="review-comment" className="text-sm font-medium text-slate-700 block mb-2">Comment (Optional)</label>
        <Textarea 
          id="review-comment"
          placeholder="How was your visit?" 
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={4}
          aria-describedby="review-comment-count"
          aria-invalid={commentTooLong}
        />
        <p id="review-comment-count" className="mt-1 text-sm text-slate-500">
          {commentLength}/500 characters{commentTooLong ? " — shorten your comment before submitting." : ""}
        </p>
      </div>
      <Button type="submit" disabled={loading || commentTooLong} className="w-full bg-sky-600 hover:bg-sky-700">
        {loading ? "Saving..." : existingReview ? "Save review" : "Submit Review"}
      </Button>
    </form>
  );
}
