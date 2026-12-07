import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { RecipePhoto } from "../../shared/recipe";
import { LaptopIcon } from "../recipes/LaptopIcon";
import { LAPTOP_ICONS } from "../recipes/laptopIcons";
import { swallowNextClick } from "../shell/useCategoryDrag";
import { PhotoImage } from "./PhotoImage";
import styles from "./photoEditor.module.css";

// The recipe editor's photos on a laptop (U52, owner's choices 2026-12-07): every photo at once,
// three across, Add photos the last tile. A photo is dragged to a new place (it lifts and follows
// the mouse, the others sliding aside to open a dashed gap where it will land), or moved with ← and
// → once focused; dropped first, it's the cover. Resting the pointer still on a photo (a fifth of
// a second) opens a flyout beside it with the whole photo, uncropped, Make cover and Delete; a small bin in
// its corner shows at once on the photo pointed at, for a quick delete. Delete is at once, with
// Undo (the editor's "Photo removed.").

/** How far the mouse moves, pressed, before a click becomes a drag. */
const THRESHOLD = 5;
/**
 * How long the pointer must stay still on a photo before its flyout opens, and, with another
 * photo's flyout open, before it moves there. Any movement starts the wait again, so a pointer
 * passing over a photo never opens it (owner's requests 2026-12-07: quicker, and only at rest).
 */
const PEEK_AFTER = 200;
const SWITCH_AFTER = 250;
/** Movement smaller than this (px) still counts as resting: a hand on a mouse is never still. */
const STILL = 3;
/** How long the flyout waits, the pointer gone, before it closes (time to reach it, crossing
 * another photo on the way). The photo area that opens over the recipe waits as long (U54). */
export const CLOSE_AFTER = 330;
/** The flyout's width, and its gap from the photo. */
const FLYOUT_WIDTH = 340;
const GAP = 12;
const EDGE = 8;

interface Drag {
  id: string;
  from: number;
  to: number;
  /** Where the mouse is, and where on the photo it was picked up. */
  x: number;
  y: number;
  grabX: number;
  grabY: number;
  width: number;
  /** Each place's middle on screen, measured as the drag starts (every place is the same size). */
  slots: { x: number; y: number }[];
}

interface Press {
  id: string;
  from: number;
  x: number;
  y: number;
}

/** The list with one photo taken from `from` and put at `to`. */
function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  if (item !== undefined) copy.splice(to, 0, item);
  return copy;
}

export function PhotoGrid({
  gallery,
  editable,
  addTile,
  onMove,
  onRemove,
  onBusy,
}: {
  gallery: RecipePhoto[];
  editable: boolean;
  /** Add photos, the last tile (null without Premium). */
  addTile: ReactNode;
  onMove: (photo: RecipePhoto, index: number) => void;
  onRemove: (photo: RecipePhoto) => void;
  /** A flyout is open or a photo pressed or dragged: the photo area stays open meanwhile (U54). */
  onBusy?: (busy: boolean) => void;
}) {
  const grid = useRef<HTMLOListElement>(null);
  const [press, setPress] = useState<Press | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [said, setSaid] = useState("");
  const [peek, setPeek] = useState<{ id: string; tile: HTMLElement; byKey: boolean } | null>(null);
  const openTimer = useRef(0);
  /** A press on a photo is giving it the focus (the mouse's flyout waits for the pointer to rest). */
  const pointerFocus = useRef(false);
  const closeTimer = useRef(0);
  // The photo to give the focus back to once it has moved: moving an element takes its focus.
  const refocus = useRef<string | null>(null);
  // The drag as the window's listeners see it, kept with the state that draws it.
  const dragging = useRef<Drag | null>(null);
  const setDragging = (next: Drag | null) => {
    dragging.current = next;
    setDrag(next);
  };

  const busy = peek !== null || press !== null;
  useEffect(() => onBusy?.(busy), [busy, onBusy]);

  const order = gallery.map((p) => p.id).join(" ");
  useLayoutEffect(() => {
    const wanted = refocus.current;
    if (!wanted) return;
    const tile = grid.current?.querySelector<HTMLElement>(
      `[data-photo-id="${wanted}"] [data-tile]`,
    );
    if (!tile) return;
    refocus.current = null;
    tile.focus();
  }, [order]);

  const stopTimers = () => {
    window.clearTimeout(openTimer.current);
    window.clearTimeout(closeTimer.current);
  };
  useEffect(() => stopTimers, []);
  const closeSoon = () => {
    window.clearTimeout(openTimer.current);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setPeek(null), CLOSE_AFTER);
  };
  const keepOpen = () => window.clearTimeout(closeTimer.current);
  /** Where the pointer came to rest, its wait for the flyout started there. */
  const restAt = useRef<{ x: number; y: number } | null>(null);
  /**
   * The pointer moved on a photo: its flyout waits for it to be still again. Another photo's
   * flyout stays open meanwhile (it may sit past this photo, on the pointer's way to it).
   */
  const restClock = (photo: RecipePhoto, tile: HTMLElement, x: number, y: number) => {
    window.clearTimeout(openTimer.current);
    restAt.current = { x, y };
    if (peek?.id === photo.id) return;
    openTimer.current = window.setTimeout(
      () => setPeek({ id: photo.id, tile, byKey: false }),
      peek ? SWITCH_AFTER : PEEK_AFTER,
    );
  };

  // Pressed on a photo: past a few pixels it becomes a drag; let go, it lands.
  useEffect(() => {
    if (!press) return;
    const move = (event: PointerEvent) => {
      const current = dragging.current;
      if (!current) {
        if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < THRESHOLD) return;
        const items = [...(grid.current?.querySelectorAll<HTMLElement>("[data-tile]") ?? [])];
        const slots = items.map((el) => {
          const box = el.getBoundingClientRect();
          return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        });
        const box = items[press.from]?.getBoundingClientRect();
        if (!box) return;
        stopTimers();
        setPeek(null);
        setDragging({
          id: press.id,
          from: press.from,
          to: press.from,
          x: event.clientX,
          y: event.clientY,
          grabX: press.x - box.left,
          grabY: press.y - box.top,
          width: box.width,
          slots,
        });
        setSaid(`Moving photo ${press.from + 1}.`);
        return;
      }
      // The place whose middle is nearest the photo's middle.
      const midX = event.clientX - current.grabX + current.width / 2;
      const midY = event.clientY - current.grabY + current.width / 2;
      let to = current.to;
      let best = Infinity;
      current.slots.forEach((slot, i) => {
        const distance = Math.hypot(slot.x - midX, slot.y - midY);
        if (distance < best) {
          best = distance;
          to = i;
        }
      });
      if (to !== current.to) setSaid(`Moving photo ${current.from + 1} to place ${to + 1}.`);
      setDragging({ ...current, x: event.clientX, y: event.clientY, to });
    };
    const up = () => {
      const current = dragging.current;
      setPress(null);
      setDragging(null);
      if (!current) return;
      swallowNextClick();
      const photo = gallery.find((p) => p.id === current.id);
      if (photo && current.to !== current.from) {
        onMove(photo, current.to);
        setSaid(`Moved photo ${current.from + 1} to place ${current.to + 1}.`);
      } else {
        setSaid("");
      }
    };
    // Escape while dragging puts the photo back.
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !dragging.current) return;
      event.preventDefault();
      event.stopPropagation();
      setPress(null);
      setDragging(null);
      setSaid("");
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", key, true);
    };
  }, [press, gallery, onMove]);

  const startPress = (event: ReactPointerEvent, photo: RecipePhoto, index: number) => {
    if (!editable || event.button !== 0 || event.pointerType === "touch") return;
    if ((event.target as HTMLElement).closest("button")) return;
    // A drag, not the browser's own dragging of the picture or selecting text.
    event.preventDefault();
    setPress({ id: photo.id, from: index, x: event.clientX, y: event.clientY });
  };

  const onTileKey = (event: KeyboardEvent, photo: RecipePhoto, index: number) => {
    if (event.key === "Escape" && peek) {
      event.preventDefault();
      setPeek(null);
      return;
    }
    // Enter: into the flyout's buttons.
    if (event.key === "Enter" && !event.repeat) {
      event.preventDefault();
      if (!peek || peek.id !== photo.id) {
        setPeek({ id: photo.id, tile: event.currentTarget as HTMLElement, byKey: true });
      }
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>("[data-photo-flyout] button:not(:disabled)")?.focus(),
      );
      return;
    }
    if (!editable || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      // The focus goes to the photo that takes its place, or the one before.
      const next = gallery[index + 1] ?? gallery[index - 1];
      if (next) refocus.current = next.id;
      onRemove(photo);
      return;
    }
    const to =
      event.key === "ArrowLeft" ? index - 1 : event.key === "ArrowRight" ? index + 1 : null;
    if (to === null) return;
    event.preventDefault();
    if (to < 0 || to >= gallery.length) return;
    refocus.current = photo.id;
    onMove(photo, to);
    setSaid(`Moved photo ${index + 1} to place ${to + 1}.`);
  };

  // While dragging, the list as it will be once dropped: the dragged photo a dashed gap.
  const shown = drag ? moved(gallery, drag.from, drag.to) : gallery;
  const lifted = drag ? gallery[drag.from] : undefined;
  const peeked = peek ? gallery.find((p) => p.id === peek.id) : undefined;
  const peekedIndex = peeked ? gallery.indexOf(peeked) : -1;

  return (
    <>
      <ol
        ref={grid}
        className={`${styles.photoGrid} ${drag ? styles.gridDragging : ""}`}
        aria-label="Photos, the first is the cover"
      >
        {shown.map((photo, index) => {
          const gap = drag?.id === photo.id;
          const at = gallery.indexOf(photo);
          return (
            <li
              key={photo.id}
              className={`${styles.gridPhoto} ${gap ? styles.gridGap : ""}`}
              data-photo-id={photo.id}
              data-hash={photo.imageHash}
            >
              <div
                className={styles.gridTile}
                data-tile=""
                data-peeked={peek?.id === photo.id ? "" : undefined}
                tabIndex={0}
                role="group"
                aria-label={`Photo ${index + 1} of ${gallery.length}${index === 0 ? ", the cover" : ""}`}
                aria-keyshortcuts={editable ? "Enter ArrowLeft ArrowRight Delete" : "Enter"}
                onPointerDown={(event) => {
                  pointerFocus.current = true;
                  requestAnimationFrame(() => (pointerFocus.current = false));
                  startPress(event, photo, at);
                }}
                onKeyDown={(event) => onTileKey(event, photo, at)}
                onDragStart={(event) => event.preventDefault()}
                onPointerEnter={(event) => {
                  if (event.pointerType === "touch" || dragging.current) return;
                  keepOpen();
                  restClock(photo, event.currentTarget, event.clientX, event.clientY);
                }}
                onPointerMove={(event) => {
                  if (event.pointerType === "touch" || dragging.current) return;
                  const at = restAt.current;
                  if (at && Math.hypot(event.clientX - at.x, event.clientY - at.y) <= STILL) return;
                  restClock(photo, event.currentTarget, event.clientX, event.clientY);
                }}
                onPointerLeave={closeSoon}
                onFocus={(event) => {
                  // From the keyboard: its flyout at once (the mouse waits for the pointer to rest).
                  if (pointerFocus.current) return;
                  stopTimers();
                  setPeek({ id: photo.id, tile: event.currentTarget, byKey: true });
                }}
                onBlur={(event) => {
                  const to = event.relatedTarget as Node | null;
                  if (to && document.querySelector("[data-photo-flyout]")?.contains(to)) return;
                  if (peek?.byKey) setPeek(null);
                }}
              >
                <PhotoImage
                  hash={photo.imageHash}
                  size="thumb"
                  width={photo.width}
                  height={photo.height}
                  // The group's name says it ("Photo 1 of 6, the cover").
                  alt=""
                  className={styles.gridThumb}
                />
                {/* Closed to its first row (U54): how many more there are, over the third photo. */}
                {index === 2 && gallery.length > 3 ? (
                  <span className={styles.more} aria-hidden="true">
                    +{gallery.length - 2}
                    <small>more</small>
                  </span>
                ) : null}
                {index === 0 ? (
                  <span className={styles.coverTag} aria-hidden="true">
                    <LaptopIcon path={LAPTOP_ICONS.star} fill />
                    Cover
                  </span>
                ) : null}
                {editable ? (
                  <button
                    type="button"
                    className={styles.bin}
                    aria-label={`Delete photo ${index + 1}`}
                    title="Delete"
                    tabIndex={-1}
                    onClick={() => {
                      stopTimers();
                      setPeek(null);
                      onRemove(photo);
                    }}
                  >
                    <LaptopIcon path={LAPTOP_ICONS.trash} />
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
        {addTile ? <li className={styles.gridAdd}>{addTile}</li> : null}
      </ol>
      {drag && lifted ? (
        <div
          className={styles.lifted}
          aria-hidden="true"
          style={{
            left: `${drag.x - drag.grabX}px`,
            top: `${drag.y - drag.grabY}px`,
            width: `${drag.width}px`,
          }}
        >
          <PhotoImage
            hash={lifted.imageHash}
            size="thumb"
            width={lifted.width}
            height={lifted.height}
            alt=""
            className={styles.gridThumb}
          />
        </div>
      ) : null}
      {peek && peeked && !drag ? (
        <PhotoFlyout
          photo={peeked}
          index={peekedIndex}
          count={gallery.length}
          tile={peek.tile}
          editable={editable}
          onEnter={keepOpen}
          onLeave={closeSoon}
          onClose={() => setPeek(null)}
          onCover={() => {
            refocus.current = peeked.id;
            onMove(peeked, 0);
            setPeek(null);
          }}
          onDelete={() => {
            const next = gallery[peekedIndex + 1] ?? gallery[peekedIndex - 1];
            if (peek.byKey && next) refocus.current = next.id;
            setPeek(null);
            onRemove(peeked);
          }}
        />
      ) : null}
      {gallery.length > 1 && editable ? (
        <p className={styles.gridHint}>Drag to change the order. The first photo is the cover.</p>
      ) : null}
      <p className="visually-hidden" role="status">
        {said}
      </p>
    </>
  );
}

/** Beside a photo: the whole photo, uncropped, with Make cover and Delete. */
function PhotoFlyout({
  photo,
  index,
  count,
  tile,
  editable,
  onEnter,
  onLeave,
  onClose,
  onCover,
  onDelete,
}: {
  photo: RecipePhoto;
  index: number;
  count: number;
  tile: HTMLElement;
  editable: boolean;
  onEnter: () => void;
  onLeave: () => void;
  onClose: () => void;
  onCover: () => void;
  onDelete: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; side: "right" | "left" } | null>(null);

  // Beside the photo, on the side with room; kept inside the window.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const r = tile.getBoundingClientRect();
    // On the left, past the whole grid, so it never covers the other photos.
    const grid = tile.closest("ol")?.getBoundingClientRect() ?? r;
    const height = el.getBoundingClientRect().height;
    const right = r.right + GAP + FLYOUT_WIDTH <= window.innerWidth - EDGE;
    const left = right ? r.right + GAP : Math.max(EDGE, grid.left - GAP - FLYOUT_WIDTH);
    const top = Math.max(EDGE, Math.min(r.top - EDGE, window.innerHeight - height - EDGE));
    setAt({ left, top, side: right ? "right" : "left" });
  }, [tile, photo.id]);

  // Scrolling or the window changing closes it.
  useEffect(() => {
    const gone = () => onClose();
    window.addEventListener("scroll", gone, { passive: true, capture: true });
    window.addEventListener("resize", gone);
    return () => {
      window.removeEventListener("scroll", gone, true);
      window.removeEventListener("resize", gone);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={box}
      className={styles.flyout}
      data-photo-flyout=""
      data-side={at?.side}
      style={at ? { left: at.left, top: at.top } : { left: -9999, top: 0 }}
      role="dialog"
      aria-label={`Photo ${index + 1} of ${count}`}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose();
        tile.focus();
      }}
    >
      <div className={styles.flyoutPhoto}>
        <PhotoImage
          hash={photo.imageHash}
          size="full"
          width={photo.width}
          height={photo.height}
          alt={`Photo ${index + 1}${index === 0 ? ", the cover" : ""}`}
          fit="contain"
          className={styles.flyoutImage}
        />
      </div>
      <div className={styles.flyoutBar}>
        <span className={styles.flyoutCount}>
          Photo {index + 1} of {count}
        </span>
        {index > 0 ? (
          <button
            type="button"
            className={styles.flyoutButton}
            disabled={!editable}
            onClick={onCover}
          >
            <LaptopIcon path={LAPTOP_ICONS.star} />
            Make cover
          </button>
        ) : (
          <span className={styles.flyoutCover}>The cover</span>
        )}
        <button
          type="button"
          className={`${styles.flyoutButton} ${styles.flyoutDelete}`}
          disabled={!editable}
          onClick={onDelete}
        >
          Delete
        </button>
      </div>
    </div>,
    document.body,
  );
}
