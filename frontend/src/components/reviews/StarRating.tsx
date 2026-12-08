import { Star } from "lucide-react";
import { cn } from "@/lib/utils";

interface StarRatingProps {
  rating: number;
  maxRating?: number;
  onRatingChange?: (rating: number) => void;
  readonly?: boolean;
}

export function StarRating({ rating, maxRating = 5, onRatingChange, readonly = false }: StarRatingProps) {
  return (
    <div className="flex gap-1">
      {[...Array(maxRating)].map((_, i) => {
        const starValue = i + 1;
        return (
          <Star
            key={i}
            className={cn(
              "h-6 w-6 transition-colors",
              starValue <= rating ? "fill-amber-400 text-amber-400" : "text-slate-300",
              !readonly && "cursor-pointer hover:scale-110"
            )}
            onClick={() => !readonly && onRatingChange?.(starValue)}
          />
        );
      })}
    </div>
  );
}