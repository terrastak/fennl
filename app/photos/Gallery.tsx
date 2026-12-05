import { useState } from "react";
import type { RecipePhoto } from "../../shared/recipe";
import { PhotoImage } from "./PhotoImage";
import { PhotoViewer } from "./PhotoViewer";
import styles from "./gallery.module.css";

// A recipe's photos on its page (phase D2; owner's choices 2026-10-24): the cover, framed on a
// computer and filling the top of the screen on a phone, with "All 4 photos" on it when there are
// more. Any of them opens the photo viewer (U42, `PhotoViewer.tsx`), where a photographed
// cookbook page can be read up close.

export function Gallery({
  photos,
  title,
  addedBy,
}: {
  /** Gallery photos in order; the first is the cover. */
  photos: RecipePhoto[];
  title: string;
  /** "Sarah", for a photo someone else in the household added; null for none. */
  addedBy: (photo: RecipePhoto) => string | null;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const cover = photos[0];
  if (!cover) return null;
  return (
    <section className={styles.gallery} aria-label="Photos">
      <button
        type="button"
        className={styles.coverButton}
        onClick={() => setOpen(0)}
        aria-label={`Open the photo of ${title} full screen`}
      >
        <PhotoImage
          hash={cover.imageHash}
          size="full"
          width={cover.width}
          height={cover.height}
          alt={`${title}`}
          className={styles.cover}
          framed
          quickFirst
        />
      </button>
      {photos.length > 1 ? (
        <button type="button" className={styles.allPhotos} onClick={() => setOpen(0)}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="5" width="18" height="14" rx="2" />
            <circle cx="9" cy="10" r="1.5" />
            <path d="m21 16-5-5-8 8" />
          </svg>
          {/* On a laptop (U23) a small "1 of 3" in the corner; elsewhere "All 3 photos". */}
          <span className={styles.allWords}>All {photos.length} photos</span>
          <span className={styles.countWords}>
            1 of {photos.length}
            <span className="visually-hidden"> photos: see them all</span>
          </span>
        </button>
      ) : null}
      {open !== null ? (
        <PhotoViewer
          photos={photos}
          index={open}
          title={title}
          addedBy={addedBy}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </section>
  );
}

/**
 * The photos a recipe was imported from (a card's two sides, cookbook pages: phase E9), kept with
 * it out of its gallery. Small copies that open full screen, to read the original.
 */
export function Originals({ photos, title }: { photos: RecipePhoto[]; title: string }) {
  const [open, setOpen] = useState<number | null>(null);
  if (photos.length === 0) return null;
  const one = photos.length === 1;
  return (
    <section aria-labelledby="originals-title">
      <h2 id="originals-title">{one ? "The original" : "The originals"}</h2>
      <ul className={styles.strip}>
        {photos.map((photo, i) => (
          <li key={photo.id}>
            <button
              type="button"
              className={styles.thumbButton}
              onClick={() => setOpen(i)}
              aria-label={
                one ? "Open the original full screen" : `Open original ${i + 1} full screen`
              }
            >
              <PhotoImage
                hash={photo.imageHash}
                size="thumb"
                width={photo.width}
                height={photo.height}
                alt=""
                className={styles.thumb}
              />
            </button>
          </li>
        ))}
      </ul>
      {open !== null ? (
        <PhotoViewer
          photos={photos}
          index={open}
          title={title}
          addedBy={() => null}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </section>
  );
}
