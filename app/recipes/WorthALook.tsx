import { useEffect, useId, useRef, useState } from "react";
import editor from "./editor.module.css";

// A mark on the import review screen ("Worth a look", "Check this") that says why when pointed
// at, tapped, or reached with the keyboard (owner's request 2026-12-08: "it would help immensely
// to know why or what I'm supposed to be looking for"). The reason floats under the mark, over
// the page, so nothing moves when it opens.

export function WorthALook({ mark }: { mark: { note: string; reason: string } }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const pointer = useRef<string>("mouse");

  // A tap anywhere else closes it (touch has no pointer leaving).
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  return (
    <span
      ref={wrap}
      className={editor.markWrap}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setOpen(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") setOpen(false);
      }}
    >
      <button
        type="button"
        className={`${editor.mark} ${editor.markButton}`}
        aria-describedby={id}
        aria-expanded={open}
        onPointerDown={(event) => {
          pointer.current = event.pointerType;
        }}
        onClick={() => setOpen((was) => (pointer.current === "mouse" ? true : !was))}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
      >
        {mark.note}
      </button>
      <span role="tooltip" id={id} className={editor.markTip} hidden={!open}>
        {mark.reason}
      </span>
    </span>
  );
}
