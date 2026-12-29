/**
 * TypeEase AI - Keyboard use of the floating assistant.
 *
 * The popup opens without taking focus. Pressing the capture shortcut again gives it the focus (see
 * PopupController.enterKeyboard); from then on Tab moves between controls, arrow keys move inside a group,
 * Enter or Space activates and Escape goes one step back. Focus rests on the result, never on Apply, so a
 * key pressed too early cannot change the user's text.
 */
import { type KeyboardEvent as ReactKeyboardEvent, type RefObject, useEffect, useLayoutEffect } from "react";

const FOCUSABLE = 'button, select, textarea, input, [tabindex="0"]';

function focusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length > 0,
  );
}

/** Buttons that belong to one group, in reading order. */
function groupItems(root: HTMLElement): HTMLButtonElement[] {
  return Array.from(root.querySelectorAll<HTMLButtonElement>("button")).filter((el) => !el.disabled);
}

const NEXT = ["ArrowRight", "ArrowDown"];
const PREVIOUS = ["ArrowLeft", "ArrowUp"];

/** The item an arrow, Home or End key leads to, or null for any other key. */
export function arrowTarget(key: string, index: number, count: number): number | null {
  if (count === 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (NEXT.includes(key)) return index < 0 ? 0 : (index + 1) % count;
  if (PREVIOUS.includes(key)) return index <= 0 ? count - 1 : index - 1;
  return null;
}

/** Move the focus inside a group of buttons. Returns the newly focused button. */
export function moveInGroup(event: ReactKeyboardEvent<HTMLElement>): HTMLButtonElement | null {
  const items = groupItems(event.currentTarget);
  const next = arrowTarget(event.key, items.indexOf(document.activeElement as HTMLButtonElement), items.length);
  if (next === null) return null;
  event.preventDefault();
  for (const item of items) item.tabIndex = item === items[next] ? 0 : -1;
  items[next].focus();
  return items[next];
}

/** One Tab stop per group: the focused button, else the pressed one, else the first. */
export function useSingleTabStop(group: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    if (!group.current) return;
    const items = groupItems(group.current);
    const stop =
      items.find((el) => el === document.activeElement) ??
      items.find((el) => el.ariaPressed === "true" || el.ariaChecked === "true") ??
      items[0];
    for (const item of items) item.tabIndex = item === stop ? 0 : -1;
  });
}

/**
 * Keeps the focus inside the card while the popup has it, shows the focus outline only for keyboard use, and
 * ignores auto-repeat, so a held Enter activates a control once.
 */
export function usePopupKeyboard(
  card: RefObject<HTMLElement | null>,
  active: boolean,
  onEscape: () => void,
): void {
  // After every render: the focused control may have been removed or disabled.
  useEffect(() => {
    const root = card.current;
    const focused = document.activeElement;
    if (!active || !root || (root.contains(focused) && !focused?.matches(":disabled"))) return;
    (root.querySelector<HTMLElement>("[data-rest]") ?? focusable(root)[0])?.focus();
  });

  useEffect(() => {
    document.documentElement.dataset.keyboard = String(active);
  }, [active]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat && ["Enter", " ", "Escape"].includes(event.key) && !isTextField(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      document.documentElement.dataset.keyboard = "true";
    };
    const onKeyDownLast = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Escape" && !event.repeat) {
        event.preventDefault();
        onEscape();
      } else if (event.key === "Tab" && card.current) {
        const stops = focusable(card.current);
        const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
        if (document.activeElement !== edge && card.current.contains(document.activeElement)) return;
        event.preventDefault();
        (event.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
      }
    };
    const onPointerDown = () => {
      document.documentElement.dataset.keyboard = "false";
    };
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("keydown", onKeyDownLast);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("keydown", onKeyDownLast);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [card, onEscape]);
}

function isTextField(target: EventTarget | null): boolean {
  return target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
}
