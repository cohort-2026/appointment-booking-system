// src/components/reviews/ReviewForm.tsx

import { useState } from "react";
import { createReview } from "@/services/bookings"; // <-- Import the new function
import { StarRating } from "./StarRating";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "react-hot-toast";

interface ReviewFormProps {
  appointmentId: string;
  onSuccess: () => void;
}

export function ReviewForm({ appointmentId, onSuccess }: ReviewFormProps) {
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      // Use the clean function instead of raw apiFetch
      await createReview({ appointmentId, rating, comment });
      toast.success("Thank you for your review!");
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
        <label className="text-sm font-medium text-slate-700 block mb-2">Comment (Optional)</label>
        <Textarea 
          placeholder="How was your visit?" 
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={4}
        />
      </div>
      <Button type="submit" disabled={loading} className="w-full bg-sky-600 hover:bg-sky-700">
        {loading ? "Submitting..." : "Submit Review"}
      </Button>
    </form>
  );
}