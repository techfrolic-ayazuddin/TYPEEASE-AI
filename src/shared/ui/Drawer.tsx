/**
 * TypeEase AI - Drawer: a modal sheet that slides in from the right edge of the window.
 *
 * Keeps the user on the current screen (e.g. Settings → AI) while a focused task is done in the sheet.
 * Accessible: role="dialog" + aria-modal, labelled by its title; focus moves into the sheet when it opens,
 * Tab/Shift+Tab stay inside it, Escape or a click on the dimmed backdrop closes it, and focus returns to
 * the control that opened it. Width adapts to small windows (never wider than the window minus a margin).
 */
import { type ReactNode, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "./cn";
import { IconButton } from "./Button";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** One line under the title. */
  description?: ReactNode;
  /** Shown before the title (an icon or a provider glyph). */
  icon?: ReactNode;
  /** Extra header content on the right, before the close button (e.g. a docs link). */
  headerAction?: ReactNode;
  /** Sticky footer (actions). */
  footer?: ReactNode;
  children: ReactNode;
  /** Preferred width in px (default 480). */
  width?: number;
  /** Element to focus first; defaults to the first focusable element in the body. */
  initialFocus?: React.RefObject<HTMLElement | null>;
  className?: string;
}

export function Drawer({
  open,
  onClose,
  title,
  description,
  icon,
  headerAction,
  footer,
  children,
  width = 480,
  initialFocus,
  className,
}: DrawerProps) {
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => {
      const target =
        initialFocus?.current ?? body.current?.querySelector<HTMLElement>(FOCUSABLE) ?? panel.current;
      target?.focus();
    }, 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !panel.current) return;
      const items = Array.from(panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null,
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown, true);
      opener?.focus();
    };
  }, [open, initialFocus]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 animate-fade-in bg-scrim" aria-hidden="true" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        style={{ width: `min(${width}px, calc(100vw - 48px))` }}
        className={cn(
          "relative flex h-full animate-slide-in-right flex-col border-l border-line bg-surface-1 shadow-lg outline-none",
          className,
        )}
      >
        <header className="flex shrink-0 items-start gap-3 border-b border-line-subtle px-6 py-4">
          {icon}
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-heading font-semibold text-fg">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-0.5 text-small text-fg-muted">
                {description}
              </p>
            )}
          </div>
          {headerAction}
          <IconButton label="Close" size="icon" className="-mr-2 size-8" onClick={onClose}>
            <X aria-hidden="true" />
          </IconButton>
        </header>
        <div ref={body} className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {children}
        </div>
        {footer && (
          <footer className="flex shrink-0 items-center gap-2 border-t border-line-subtle px-6 py-3">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}
