import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import type { RecipePhoto } from "../../shared/recipe";
import { usePointer } from "../recipes/usePointer";
import { photoUrl } from "./cache";
import { PhotoImage } from "./PhotoImage";
import { currentPhotoCache, usePhotoUrl } from "./usePhoto";
import styles from "./photoViewer.module.css";
import {
  clamp,
  fileName,
  FITTED,
  fitted,
  maxScale,
  step,
  zoomAt,
  zoomWords,
  type Size,
  type View,
} from "./viewerZoom";

// Viewing a recipe's photos (U42, owner's choices 2026-12-05). On a computer, a light box over the
// dimmed page: the photo on the left, a panel on the right with "1 of 3", ✕, every photo small to
// jump to, zoom and Download. On a phone or tablet, the dark full screen: ✕, "1 of 3" and Share
// at the top, dots at the foot; swipe between photos, pinch or double-tap to zoom, swipe down to
// close. Either way the photo fits whole when it opens, and zooms to read a cookbook page.

const ICONS = {
  x: "M6 6l12 12M18 6 6 18",
  left: "m15 5-7 7 7 7",
  right: "m9 5 7 7-7 7",
  zoomIn: "M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0M11 8v6M8 11h6M16 16l4.5 4.5",
  zoomOut: "M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0M8 11h6M16 16l4.5 4.5",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  share: "M12 3v12M7.5 7.5 12 3l4.5 4.5M8 10H6v10h12V10h-2",
};

function Icon({ path, size = 22 }: { path: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

/** A swipe this far (px) moves to the next photo; down this far closes. */
const SWIPE = 60;
const SWIPE_CLOSE = 110;

export function PhotoViewer({
  photos,
  index,
  title,
  addedBy,
  onIndex,
  onClose,
  actions,
}: {
  photos: RecipePhoto[];
  index: number;
  title: string;
  /** "Sarah", for a photo someone else in the household added; null for none. */
  addedBy: (photo: RecipePhoto) => string | null;
  onIndex: (index: number) => void;
  onClose: () => void;
  /** What can be done to the photo shown (the recipe editor's, U52): under it. */
  actions?: ReactNode;
}) {
  const laptop = usePointer();
  const dialog = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Size>({ width: 0, height: 0 });
  const [view, setView] = useState<View>(FITTED);
  // How far a swipe has carried the photo (phone, fitted): it follows the finger until let go.
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [saving, setSaving] = useState(false);
  // While a finger or the mouse holds the photo it follows at once; let go, it settles smoothly.
  const [holding, setHolding] = useState(false);
  // It eases only into what the person did (a zoom, a swipe let go): opening, or another photo,
  // just shows it where it belongs.
  const [easing, setEasing] = useState(false);
  const photo = photos[index];
  const many = photos.length > 1;

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  // The stage's size, kept as the window changes.
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setStage({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [laptop]);

  // Another photo starts fitted.
  const [shownIndex, setShownIndex] = useState(index);
  if (shownIndex !== index) {
    setShownIndex(index);
    setView(FITTED);
    setDrag(null);
    setEasing(false);
  }

  const size: Size = photo ? { width: photo.width, height: photo.height } : stage;
  const fit = fitted(size, stage);
  const max = maxScale(size, fit);
  const zoomed = view.scale > 1.001;
  // The view kept inside the stage, as the window may have changed since it was set.
  const shown = clamp(view, fit, stage);

  const go = useCallback(
    (to: number) => {
      if (photos.length < 2) return;
      onIndex((to + photos.length) % photos.length);
    },
    [onIndex, photos.length],
  );

  // A point on the screen, measured from the stage's middle.
  const fromMiddle = (clientX: number, clientY: number) => {
    const box = stageRef.current?.getBoundingClientRect();
    if (!box) return { px: 0, py: 0 };
    return { px: clientX - box.left - box.width / 2, py: clientY - box.top - box.height / 2 };
  };

  const zoomTo = (scale: number, px = 0, py = 0) => {
    setEasing(true);
    setView((current) => zoomAt(clamp(current, fit, stage), scale, px, py, fit, stage, max));
  };

  // The wheel zooms at the pointer (computer; a trackpad's pinch comes as a wheel too). Its
  // listener isn't passive, so the page behind doesn't scroll.
  const wheel = useRef<(event: WheelEvent) => void>(() => undefined);
  useEffect(() => {
    wheel.current = (event: WheelEvent) => {
      event.preventDefault();
      const { px, py } = fromMiddle(event.clientX, event.clientY);
      const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002));
      zoomTo(shown.scale * factor, px, py);
    };
  });
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const listener = (event: WheelEvent) => wheel.current(event);
    el.addEventListener("wheel", listener, { passive: false });
    return () => el.removeEventListener("wheel", listener);
  }, [laptop]);

  // Fingers and the mouse on the photo: drag to move a zoomed photo, pinch to zoom, and on a
  // touch screen swipe sideways to move between photos and down to close; a double-tap zooms.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<
    | { kind: "pan"; x: number; y: number; view: View }
    | { kind: "swipe"; x: number; y: number }
    | { kind: "pinch"; distance: number; view: View }
    | null
  >(null);
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);
  // The swipe so far, read when the finger lifts (the state may not have drawn yet).
  const swiped = useRef<{ x: number; y: number } | null>(null);

  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    if (!a || !b) return null;
    return {
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    };
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // A press on the arrows or anything else in the stage isn't a drag.
    if ((event.target as HTMLElement).closest("button")) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A pointer the browser no longer knows: the moves still come while it's over the photo.
    }
    setHolding(true);
    setEasing(true);
    const two = spread();
    if (two) {
      gesture.current = { kind: "pinch", distance: two.distance, view: shown };
      setDrag(null);
    } else if (zoomed) {
      gesture.current = { kind: "pan", x: event.clientX, y: event.clientY, view: shown };
    } else if (event.pointerType !== "mouse") {
      gesture.current = { kind: "swipe", x: event.clientX, y: event.clientY };
      swiped.current = null;
    } else {
      gesture.current = null;
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const g = gesture.current;
    if (!g) return;
    if (g.kind === "pinch") {
      const two = spread();
      if (!two || g.distance === 0) return;
      const { px, py } = fromMiddle(two.x, two.y);
      setView(zoomAt(g.view, (g.view.scale * two.distance) / g.distance, px, py, fit, stage, max));
    } else if (g.kind === "pan") {
      setView(
        clamp(
          {
            scale: g.view.scale,
            x: g.view.x + event.clientX - g.x,
            y: g.view.y + event.clientY - g.y,
          },
          fit,
          stage,
        ),
      );
    } else {
      const dx = event.clientX - g.x;
      const dy = event.clientY - g.y;
      // Sideways moves between photos (when there are others); down closes; never up.
      swiped.current =
        Math.abs(dx) > Math.abs(dy)
          ? { x: many ? dx : dx / 4, y: 0 }
          : { x: 0, y: Math.max(0, dy) };
      setDrag(swiped.current);
    }
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);
    if (pointers.current.size === 0) setHolding(false);
    const g = gesture.current;
    if (g?.kind === "pinch") {
      // One finger left on the photo carries on moving it.
      const [rest] = [...pointers.current.values()];
      gesture.current = rest ? { kind: "pan", x: rest.x, y: rest.y, view: shown } : null;
      return;
    }
    gesture.current = null;
    const moved = g?.kind === "swipe" ? (swiped.current ?? { x: 0, y: 0 }) : { x: 0, y: 0 };
    swiped.current = null;
    if (g?.kind === "swipe") {
      setDrag(null);
      if (many && moved.x <= -SWIPE) return go(index + 1);
      if (many && moved.x >= SWIPE) return go(index - 1);
      if (moved.y >= SWIPE_CLOSE) return dialog.current?.close();
    }
    // A double-tap (touch) zooms in where it lands, or back to fitted.
    if (event.pointerType !== "mouse") {
      const now = event.timeStamp;
      const last = lastTap.current;
      const still = Math.abs(moved.x) < 10 && moved.y < 10;
      if (
        still &&
        last &&
        now - last.time < 320 &&
        Math.hypot(event.clientX - last.x, event.clientY - last.y) < 30
      ) {
        lastTap.current = null;
        const { px, py } = fromMiddle(event.clientX, event.clientY);
        zoomTo(zoomed ? 1 : 2.5, px, py);
      } else if (still) {
        lastTap.current = { time: now, x: event.clientX, y: event.clientY };
      }
    }
  };

  const save = async () => {
    if (!photo || saving) return;
    setSaving(true);
    try {
      const cache = currentPhotoCache();
      const blob = cache
        ? await cache.get(photo.imageHash, "full")
        : await fetch(photoUrl(photo.imageHash, "full")).then((r) => {
            if (!r.ok) throw new Error(String(r.status));
            return r.blob();
          });
      const name = fileName(title, index, photos.length, blob.type);
      // A phone shares the photo itself through its own share menu (Save Image and Print are in
      // it); a computer, or a phone that can't share a file, downloads it.
      if (!laptop) {
        const file = new File([blob], name, { type: blob.type });
        if (navigator.canShare?.({ files: [file] })) {
          try {
            await navigator.share({ files: [file], title });
          } catch {
            // Closed without sharing.
          }
          return;
        }
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      // Offline and not kept here: nothing to save.
    } finally {
      setSaving(false);
    }
  };

  // The keys, wherever the focus is while it's open (a button just pressed may have gone).
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    keys.current = (event: KeyboardEvent) => {
      if (event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === "ArrowRight" && many) go(index + 1);
      else if (event.key === "ArrowLeft" && many) go(index - 1);
      else if (event.key === "+" || event.key === "=") zoomTo(step(shown.scale, 1, max));
      else if (event.key === "-") zoomTo(step(shown.scale, -1, max));
      else if (event.key === "0") zoomTo(1);
      else return;
      event.preventDefault();
    };
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // The photos either side are fetched ahead, so moving on shows them at once.
  usePhotoUrl(many ? (photos[(index + 1) % photos.length]?.imageHash ?? null) : null, "full");
  usePhotoUrl(
    many ? (photos[(index - 1 + photos.length) % photos.length]?.imageHash ?? null) : null,
    "full",
  );

  if (!photo) return null;
  const by = addedBy(photo);
  const count = (
    <p className={styles.count} aria-hidden={!many}>
      {many ? (
        <>
          <b>{index + 1}</b> of {photos.length}
        </>
      ) : null}
    </p>
  );
  const close = (
    <button
      type="button"
      className={styles.iconButton}
      aria-label="Close"
      onClick={() => dialog.current?.close()}
    >
      <Icon path={ICONS.x} />
    </button>
  );
  const width = fit.width * shown.scale;
  const height = fit.height * shown.scale;
  const offsetX = shown.x + (drag?.x ?? 0);
  const offsetY = shown.y + (drag?.y ?? 0);
  const fade = drag && drag.y > 0 ? Math.max(0.35, 1 - drag.y / 400) : 1;

  const stageEl = (
    <div
      ref={stageRef}
      className={`${styles.stage} ${zoomed ? styles.zoomed : ""}`}
      data-zoom={shown.scale.toFixed(2)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest("button")) return;
        const { px, py } = fromMiddle(event.clientX, event.clientY);
        zoomTo(zoomed ? 1 : 2, px, py);
      }}
    >
      <div className={styles.clip}>
        {fit.width > 0 ? (
          <div
            className={`${styles.photo} ${easing && !holding ? styles.settle : ""}`}
            style={{
              width,
              height,
              transform: `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px))`,
              opacity: fade,
            }}
          >
            <PhotoImage
              key={photo.id}
              hash={photo.imageHash}
              size="full"
              width={photo.width}
              height={photo.height}
              alt={`${title}, photo ${index + 1} of ${photos.length}`}
              className={styles.image}
              fit="contain"
              quickFirst
            />
          </div>
        ) : null}
      </div>
      {laptop && many ? (
        <>
          <button
            type="button"
            className={`${styles.arrow} ${styles.arrowLeft}`}
            aria-label="Previous photo"
            onClick={() => go(index - 1)}
          >
            <Icon path={ICONS.left} size={24} />
          </button>
          <button
            type="button"
            className={`${styles.arrow} ${styles.arrowRight}`}
            aria-label="Next photo"
            onClick={() => go(index + 1)}
          >
            <Icon path={ICONS.right} size={24} />
          </button>
        </>
      ) : null}
    </div>
  );

  return (
    <dialog
      ref={dialog}
      className={laptop ? styles.box : styles.dark}
      aria-label={`Photo ${index + 1} of ${photos.length}: ${title}`}
      onClose={onClose}
      onClick={(event) => {
        // A click on the dimmed page around the box closes it (computer).
        if (!laptop || event.target !== dialog.current) return;
        const box = dialog.current.getBoundingClientRect();
        const inside =
          event.clientX >= box.left &&
          event.clientX <= box.right &&
          event.clientY >= box.top &&
          event.clientY <= box.bottom;
        if (!inside) dialog.current.close();
      }}
    >
      {laptop ? (
        <>
          {stageEl}
          <div className={styles.panel}>
            <div className={styles.panelTop}>
              {count}
              {close}
            </div>
            {by ? <p className={styles.by}>Added by {by}</p> : null}
            {many ? (
              <ul className={styles.thumbs} aria-label="Photos">
                {photos.map((p, i) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className={styles.thumb}
                      aria-label={`Photo ${i + 1}`}
                      aria-current={i === index ? "true" : undefined}
                      onClick={() => onIndex(i)}
                    >
                      <PhotoImage
                        hash={p.imageHash}
                        size="thumb"
                        width={p.width}
                        height={p.height}
                        alt=""
                        className={styles.thumbImage}
                      />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {actions ? <div className={styles.actions}>{actions}</div> : null}
            <div className={styles.tools}>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Zoom out"
                aria-disabled={!zoomed}
                onClick={() => zoomed && zoomTo(step(shown.scale, -1, max))}
              >
                <Icon path={ICONS.zoomOut} />
              </button>
              <button
                type="button"
                className={styles.zoomWords}
                aria-label={zoomed ? `Zoomed to ${zoomWords(shown.scale)}: fit it` : "Fitted"}
                aria-disabled={!zoomed}
                onClick={() => zoomed && zoomTo(1)}
              >
                {zoomWords(shown.scale)}
              </button>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Zoom in"
                aria-disabled={shown.scale >= max - 0.001}
                onClick={() => zoomTo(step(shown.scale, 1, max))}
              >
                <Icon path={ICONS.zoomIn} />
              </button>
              <span className={styles.toolsGap} />
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Download"
                title="Download"
                disabled={saving}
                onClick={() => void save()}
              >
                <Icon path={ICONS.download} />
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className={styles.bar}>
            {close}
            {count}
            <button
              type="button"
              className={styles.iconButton}
              aria-label="Share"
              disabled={saving}
              onClick={() => void save()}
            >
              {/* The size of the phone's own Share icon (owner's request 2026-12-15). */}
              <Icon path={ICONS.share} size={28} />
            </button>
          </div>
          {stageEl}
          <div className={styles.foot}>
            {actions ? <div className={styles.actions}>{actions}</div> : null}
            <p className={styles.by}>{by ? `Added by ${by}` : ""}</p>
            {many ? (
              <div className={styles.dots} aria-hidden="true">
                {photos.map((p, i) => (
                  <span key={p.id} className={i === index ? styles.dotOn : styles.dot} />
                ))}
              </div>
            ) : null}
          </div>
        </>
      )}
    </dialog>
  );
}
