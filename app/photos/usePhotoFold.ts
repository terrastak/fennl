import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { CLOSE_AFTER } from "./PhotoGrid";

// The recipe editor's photos on a laptop, more than one row of them (U54, owner's choices
// 2026-12-07): closed, only the first row shows, so the recipe below never moves as photos are
// added; the pointer in the photo area (or files dragged over it, or the keyboard's focus) opens
// every photo in a panel laid over the recipe, the section keeping its closed height. It closes a
// moment after the pointer leaves, unless a photo's flyout is open or a photo is being dragged.

export function usePhotoFold(folds: boolean) {
  const fold = useRef<HTMLDivElement>(null);
  const [hovering, setHovering] = useState(false);
  const [keyed, setKeyed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [closedHeight, setClosedHeight] = useState<number | null>(null);
  const leaveTimer = useRef(0);
  /** A press is giving the focus: the mouse's opening is the pointer's, not the keyboard's. */
  const pointerFocus = useRef(false);
  /** Closed with Escape: the focus moved inside meanwhile doesn't open it again. */
  const escaped = useRef(false);
  const open = folds && (hovering || keyed || busy);

  // The closed height, kept while it's open so nothing below moves.
  useLayoutEffect(() => {
    const el = fold.current;
    if (!folds || open || !el) return;
    const measure = () => setClosedHeight(el.offsetHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [folds, open]);

  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  const pointIn = useCallback(() => {
    window.clearTimeout(leaveTimer.current);
    setHovering(true);
  }, []);
  const pointOut = useCallback(() => {
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => setHovering(false), CLOSE_AFTER);
  }, []);

  // Opened by a touch (a laptop's touch screen): it closes on a touch or click outside.
  useEffect(() => {
    if (!open) return;
    const outside = (event: globalThis.PointerEvent) => {
      const target = event.target as Node;
      if (fold.current?.contains(target)) return;
      if (document.querySelector("[data-photo-flyout]")?.contains(target)) return;
      setHovering(false);
    };
    window.addEventListener("pointerdown", outside, true);
    return () => window.removeEventListener("pointerdown", outside, true);
  }, [open]);

  const panel = {
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType !== "touch") pointIn();
    },
    // After files are dropped the pointer gets no new "enter": a move inside opens it again.
    onPointerMove: (event: PointerEvent) => {
      if (event.pointerType !== "touch" && !hovering) pointIn();
    },
    onPointerLeave: (event: PointerEvent) => {
      if (event.pointerType !== "touch") pointOut();
    },
    onPointerDown: (event: PointerEvent) => {
      pointerFocus.current = true;
      requestAnimationFrame(() => (pointerFocus.current = false));
      // The mouse or a finger took over from the keyboard: it closes as the pointer leaves.
      setKeyed(false);
      if (event.pointerType === "touch") pointIn();
    },
    onFocus: () => {
      if (pointerFocus.current || escaped.current) return;
      setKeyed(true);
    },
    onBlur: (event: FocusEvent) => {
      const to = event.relatedTarget as Node | null;
      if (to && fold.current?.contains(to)) return;
      if (to && document.querySelector("[data-photo-flyout]")?.contains(to)) return;
      setKeyed(false);
      escaped.current = false;
    },
    onKeyDown: (event: KeyboardEvent) => {
      // Escape closes a photo's flyout first (it stops the key there), then the area.
      if (event.key !== "Escape" || event.defaultPrevented || !open) return;
      event.preventDefault();
      escaped.current = true;
      // A photo past the first row is hidden once closed: the focus goes to the third.
      const tiles = [...(fold.current?.querySelectorAll<HTMLElement>("[data-tile]") ?? [])];
      const at = tiles.indexOf(document.activeElement as HTMLElement);
      if (at > 2 || (at === -1 && fold.current?.contains(document.activeElement))) {
        tiles[Math.min(2, tiles.length - 1)]?.focus();
      }
      window.clearTimeout(leaveTimer.current);
      setHovering(false);
      setKeyed(false);
    },
  };

  return {
    foldRef: fold,
    open,
    /** The section's height while open: what it was closed. */
    height: open && closedHeight !== null ? closedHeight : undefined,
    panel,
    /** Files dragged over the section open it; gone or dropped, it closes a moment later. */
    dragOver: folds ? pointIn : () => undefined,
    dragOut: folds ? pointOut : () => undefined,
    setBusy,
  };
}
