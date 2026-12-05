/**
 * TypeEase AI - Toast notifications (Radix Toast).
 *
 * Wrap the app in <ToastProvider>, then call `const { toast } = useToast()`.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import * as ToastPrimitive from "@radix-ui/react-toast";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { cn } from "./cn";

export type ToastVariant = "default" | "success" | "warning" | "danger";

export interface ToastOptions {
  title: string;
  description?: string;
  variant?: ToastVariant;
  /** Milliseconds before auto-dismiss. Default 4000. */
  duration?: number;
}

const ICONS: Record<ToastVariant, { icon: typeof Info; className: string }> = {
  default: { icon: Info, className: "text-accent-fg" },
  success: { icon: CheckCircle2, className: "text-success" },
  warning: { icon: AlertTriangle, className: "text-warning" },
  danger: { icon: XCircle, className: "text-danger" },
};

interface ToastItemProps extends ToastOptions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ToastItem({
  title,
  description,
  variant = "default",
  duration = 4000,
  open,
  onOpenChange,
}: ToastItemProps) {
  const { icon: Icon, className } = ICONS[variant];
  return (
    <ToastPrimitive.Root
      open={open}
      onOpenChange={onOpenChange}
      duration={duration}
      type={variant === "danger" ? "foreground" : "background"}
      className={cn(
        "pointer-events-auto flex w-full items-start gap-3 rounded-xl border border-line bg-surface-2 p-3.5 pr-2.5 shadow-lg",
        "data-[state=open]:animate-toast-in data-[state=closed]:animate-toast-out",
        "data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] data-[swipe=end]:animate-toast-out",
      )}
    >
      <Icon className={cn("mt-px size-4 shrink-0", className)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <ToastPrimitive.Title className="text-small font-medium text-fg">{title}</ToastPrimitive.Title>
        {description ? (
          <ToastPrimitive.Description className="mt-0.5 text-small text-fg-muted">
            {description}
          </ToastPrimitive.Description>
        ) : null}
      </div>
      <ToastPrimitive.Close
        aria-label="Dismiss notification"
        className="rounded-md p-1 text-fg-subtle outline-none transition-colors hover:bg-overlay-strong hover:text-fg focus-visible:ring-2 focus-visible:ring-accent"
      >
        <X className="size-3.5" aria-hidden="true" />
      </ToastPrimitive.Close>
    </ToastPrimitive.Root>
  );
}

type Notice = ToastOptions & { id: number; open: boolean };

const ToastContext = createContext<((options: ToastOptions) => void) | null>(null);

let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [notices, setNotices] = useState<Notice[]>([]);

  const toast = useCallback((options: ToastOptions) => {
    const id = nextId++;
    setNotices((current) => [...current.slice(-3), { ...options, id, open: true }]);
  }, []);

  const handleOpenChange = useCallback((id: number, open: boolean) => {
    if (open) return;
    setNotices((current) => current.map((n) => (n.id === id ? { ...n, open: false } : n)));
    // Remove after the exit animation.
    window.setTimeout(() => setNotices((current) => current.filter((n) => n.id !== id)), 200);
  }, []);

  return (
    <ToastPrimitive.Provider swipeDirection="right" label="Notification">
      <ToastContext.Provider value={toast}>
        {children}
        {notices.map(({ id, open, ...options }) => (
          <ToastItem key={id} {...options} open={open} onOpenChange={(o) => handleOpenChange(id, o)} />
        ))}
        <ToastPrimitive.Viewport className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-2 outline-none" />
      </ToastContext.Provider>
    </ToastPrimitive.Provider>
  );
}

export function useToast() {
  const toast = useContext(ToastContext);
  if (!toast) throw new Error("useToast must be used within <ToastProvider>");
  return useMemo(() => ({ toast }), [toast]);
}
