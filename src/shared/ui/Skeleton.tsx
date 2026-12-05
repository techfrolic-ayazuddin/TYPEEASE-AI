/**
 * TypeEase AI - Skeleton loading placeholders.
 */
import { forwardRef, type HTMLAttributes } from "react";
import { cn } from "./cn";

const shimmer =
  "animate-shimmer bg-[length:200%_100%] bg-[linear-gradient(90deg,var(--color-surface-2)_0%,var(--color-surface-3)_50%,var(--color-surface-2)_100%)]";

const Skeleton = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} aria-hidden="true" className={cn("h-4 rounded-md", shimmer, className)} {...props} />
  ),
);
Skeleton.displayName = "Skeleton";

interface SkeletonTextProps extends HTMLAttributes<HTMLDivElement> {
  lines?: number;
}

const SkeletonText = forwardRef<HTMLDivElement, SkeletonTextProps>(
  ({ className, lines = 3, ...props }, ref) => (
    <div ref={ref} aria-hidden="true" className={cn("space-y-2.5", className)} {...props}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("h-3", i === lines - 1 ? "w-3/5" : "w-full")} />
      ))}
    </div>
  ),
);
SkeletonText.displayName = "SkeletonText";

const SkeletonCard = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      role="status"
      aria-label="Loading"
      className={cn("space-y-4 rounded-xl border border-line-subtle bg-surface-1 p-5", className)}
      {...props}
    >
      <div className="flex items-center gap-3">
        <Skeleton className="size-9 rounded-lg" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3.5 w-2/5" />
          <Skeleton className="h-3 w-1/4" />
        </div>
      </div>
      <SkeletonText lines={2} />
    </div>
  ),
);
SkeletonCard.displayName = "SkeletonCard";

export { Skeleton, SkeletonText, SkeletonCard };
