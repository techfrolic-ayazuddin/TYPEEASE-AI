/**
 * TypeEase AI - Brand mark (same geometry as resources/icon.png).
 */
import { cn } from "./cn";

export function BrandMark({ className, sparkle = true }: { className?: string; sparkle?: boolean }) {
  const shift = sparkle ? -6 : 0;
  return (
    <svg viewBox="0 0 100 100" className={cn("size-6 shrink-0", className)} aria-hidden="true">
      <rect width="100" height="100" rx="24" fill="var(--color-accent)" />
      <rect x={24 + shift} y="24" width="52" height="13" rx="4.5" fill="#fff" />
      <rect x={43.5 + shift} y="24" width="13" height="54" rx="4.5" fill="#fff" />
      {sparkle ? <path d="M75 55 L79 66 L90 70 L79 74 L75 85 L71 74 L60 70 L71 66 Z" fill="#fff" /> : null}
    </svg>
  );
}
