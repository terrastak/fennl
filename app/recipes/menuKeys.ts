import { useLayoutEffect, useState, type KeyboardEvent } from "react";

// Shared by the right-click menus (the recipe list's columns, U43; the left panel's categories, U47).

const EDGE = 8;

/** Kept inside the window: the menu opens at the pointer, moved in from an edge it would cross. */
export function useInWindow(ref: React.RefObject<HTMLElement | null>, x: number, y: number) {
  const [at, setAt] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    setAt({
      left: Math.max(EDGE, Math.min(x, window.innerWidth - box.width - EDGE)),
      top: Math.max(EDGE, Math.min(y, window.innerHeight - box.height - EDGE)),
    });
  }, [ref, x, y]);
  return at;
}

/** Up and down through a menu's items with the arrow keys; Home and End to the ends. */
export function moveFocus(menu: HTMLElement | null, event: KeyboardEvent, current: Element | null) {
  if (!menu) return false;
  const items = [
    ...menu.querySelectorAll<HTMLElement>("[role=menuitem]:not([aria-disabled=true])"),
  ];
  if (items.length === 0) return false;
  const at = items.indexOf(current as HTMLElement);
  let next: HTMLElement | undefined;
  if (event.key === "ArrowDown") next = items[(at + 1) % items.length];
  else if (event.key === "ArrowUp") next = items[(at - 1 + items.length) % items.length];
  else if (event.key === "Home") next = items[0];
  else if (event.key === "End") next = items[items.length - 1];
  if (!next) return false;
  event.preventDefault();
  next.focus();
  return true;
}
