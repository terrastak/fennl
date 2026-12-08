import { useEffect, useState } from "react";
import { looksLikePhoto } from "../../shared/importKinds";
import { droppedPhotoClaim, queueImport } from "../import/dropQueue";
import { navigate } from "../navigation";
import styles from "./DropAnywhere.module.css";

// Drop anywhere in Fennl (U55 part 1, owner's choices 2026-12-08): files or a link dragged over any
// page dim the window with "Drop to import"; dropped, the Import page opens with them, each a row
// under "Just now". In the recipe editor, photos dropped anywhere go on that recipe instead (owner's
// choice 2026-12-08). A drag that starts inside Fennl (a link on the page, words in a box) is left
// alone, as is a link or text dropped into a box you type in, and a page's own drop area (the
// editor's photos) still takes what's dropped on it.

interface Over {
  /** Files (photos, PDFs…), or only a link. */
  files: number;
  /** Every file a photo, and a page that takes photos is open. */
  claimed: boolean;
}

const fromOutside = (event: DragEvent, inside: boolean) =>
  !inside &&
  event.dataTransfer !== null &&
  [...event.dataTransfer.types].some((type) => type === "Files" || type === "text/uri-list");

const hasFiles = (event: DragEvent) => [...(event.dataTransfer?.types ?? [])].includes("Files");

/** A box you type in, which takes a dropped link or text itself. */
const typingTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest("input, textarea, [contenteditable='true'], .cm-content") !== null;

/** The first address in a dropped link list (lines starting # are notes). */
function droppedLink(data: DataTransfer): string | null {
  const list = data.getData("text/uri-list");
  const line = list
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("#"));
  return line ?? null;
}

function describe(data: DataTransfer | null): Over {
  const items = [...(data?.items ?? [])].filter((item) => item.kind === "file");
  const photos = items.length > 0 && items.every((item) => looksLikePhoto("", item.type));
  return { files: items.length, claimed: photos && droppedPhotoClaim() !== null };
}

export function DropAnywhere() {
  const [over, setOver] = useState<Over | null>(null);

  useEffect(() => {
    let inside = false;
    let depth = 0;
    const start = () => {
      inside = true;
    };
    const end = () => {
      inside = false;
    };
    const enter = (event: DragEvent) => {
      if (!fromOutside(event, inside)) return;
      depth += 1;
      setOver(describe(event.dataTransfer));
    };
    const overPage = (event: DragEvent) => {
      if (!fromOutside(event, inside)) return;
      // A link over a box you type in drops into the box, as it always has.
      if (!hasFiles(event) && typingTarget(event.target)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    };
    const leave = (event: DragEvent) => {
      if (!fromOutside(event, inside)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(null);
    };
    const drop = (event: DragEvent) => {
      depth = 0;
      setOver(null);
      const data = event.dataTransfer;
      if (inside || !data) {
        inside = false;
        return;
      }
      // Taken by a drop area on the page (the editor's photos), or a box's own drop.
      if (event.defaultPrevented) return;
      if (!hasFiles(event) && typingTarget(event.target)) return;
      event.preventDefault();
      const files = [...data.files];
      if (files.length > 0) {
        const claim = droppedPhotoClaim();
        if (claim && files.every((file) => looksLikePhoto(file.name, file.type)) && claim(files)) {
          return;
        }
        queueImport({ kind: "files", files });
      } else {
        const url = droppedLink(data);
        if (!url) return;
        queueImport({ kind: "link", url });
      }
      if (window.location.pathname !== "/import") navigate("/import");
    };
    window.addEventListener("dragstart", start);
    window.addEventListener("dragend", end);
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", overPage);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragstart", start);
      window.removeEventListener("dragend", end);
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", overPage);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, []);

  if (!over) return null;
  const words = over.claimed
    ? {
        big: "Drop to add to this recipe",
        small: over.files === 1 ? "1 photo" : `${over.files} photos`,
      }
    : {
        big: "Drop to import",
        small: over.files === 0 ? "A link" : over.files === 1 ? "1 file" : `${over.files} files`,
      };
  return (
    <div className={styles.overlay} aria-hidden="true" data-drop-anywhere="">
      <div className={styles.box}>
        <svg className={styles.icon} viewBox="0 0 48 48" aria-hidden="true">
          <path d="M14 30h-2a8 8 0 0 1-1-15.9A12 12 0 0 1 34 12a9 9 0 0 1 2 18h-2" />
          <path d="M24 22v18M17 29l7-7 7 7" />
        </svg>
        <p className={styles.big}>{words.big}</p>
        <p className={styles.small}>{words.small}</p>
      </div>
    </div>
  );
}
