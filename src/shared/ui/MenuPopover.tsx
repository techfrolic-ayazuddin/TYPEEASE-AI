/** Portaled, scrollable menu with viewport placement and local keyboard navigation. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { menuPosition } from "./menu-position";

export function MenuPopover({
  anchor,
  onClose,
  label,
  children,
}: {
  anchor: RefObject<HTMLButtonElement>;
  onClose: () => void;
  label: string;
  children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<ReturnType<typeof menuPosition> | null>(null);
  useLayoutEffect(() => {
    const update = () => {
      if (!anchor.current || !menu.current) return;
      setPosition(
        menuPosition(anchor.current.getBoundingClientRect(), 256, menu.current.scrollHeight, {
          width: window.innerWidth,
          height: window.innerHeight,
        }),
      );
    };
    const pointer = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node) && !anchor.current?.contains(event.target as Node))
        onClose();
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    document.addEventListener("pointerdown", pointer);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      document.removeEventListener("pointerdown", pointer);
    };
  }, [anchor, onClose, children]);
  const positioned = position !== null;
  useEffect(() => {
    if (!positioned) return;
    const timer = window.setTimeout(
      () =>
        (
          menu.current?.querySelector<HTMLElement>("[data-menu-search]") ??
          menu.current?.querySelector<HTMLElement>('[aria-checked="true"]:not(:disabled)') ??
          menu.current?.querySelector<HTMLElement>(
            '[role="menuitemradio"]:not(:disabled), [role="menuitem"]:not(:disabled)',
          )
        )?.focus(),
      0,
    );
    return () => window.clearTimeout(timer);
  }, [positioned]);
  return createPortal(
    <div
      ref={menu}
      role="menu"
      aria-label={label}
      style={{ position: "fixed", ...position }}
      className="z-50 overflow-y-auto overscroll-contain rounded-lg border border-line-strong bg-surface-3 p-1 shadow-lg"
      onBlur={(event) => {
        if (
          !event.currentTarget.contains(event.relatedTarget as Node) &&
          event.relatedTarget !== anchor.current
        )
          onClose();
      }}
      onKeyDown={(event) => {
        const items = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            '[role="menuitemradio"]:not(:disabled), [role="menuitem"]:not(:disabled)',
          ),
        );
        const index = items.indexOf(document.activeElement as HTMLElement);
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
          anchor.current?.focus();
        } else if (event.key === "Tab") {
          onClose();
          anchor.current?.focus();
        } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          if (event.target instanceof HTMLInputElement && ["Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? items.length - 1
                : index < 0
                  ? event.key === "ArrowDown"
                    ? 0
                    : items.length - 1
                  : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
          items[next]?.focus();
          items[next]?.scrollIntoView({ block: "nearest" });
        }
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
