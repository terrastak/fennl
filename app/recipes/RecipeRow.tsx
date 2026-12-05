import { memo, useRef } from "react";
import type { RecipeSummary } from "../sync/dbProtocol";
import type { SearchHit } from "../sync/search";
import { PhotoImage } from "../photos/PhotoImage";
import { Link } from "../router";
import { madeAgo, minutesText } from "./format";
import { Highlight } from "./Highlight";
import styles from "./listRows.module.css";

// A recipe as a row of the list view (U43, owner's choices 2026-12-05: mockup A, "my eye doesn't
// feel overwhelmed"): a small photo, the title, its categories under it; then on a larger screen
// the time, the person's stars, when it was last made and the heart, lined up down the list with
// no headings; on a phone just the time and the heart. Its letter (A to Z) is kept on it for the
// list's letters to jump to.

const REST_MS = 150;

function Heart() {
  return (
    <span className={styles.heart}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
      </svg>
      <span className="visually-hidden">Favorite</span>
    </span>
  );
}

function Stars({ rating }: { rating: number }) {
  if (rating <= 0) return null;
  return (
    <span className={styles.stars}>
      <span aria-hidden="true">
        {"★".repeat(rating)}
        <span className={styles.starsOff}>{"★".repeat(Math.max(0, 5 - rating))}</span>
      </span>
      <span className="visually-hidden">
        {rating} {rating === 1 ? "star" : "stars"}
      </span>
    </span>
  );
}

export const RecipeRow = memo(function RecipeRow({
  recipe,
  letter,
  wide,
  today,
  selecting,
  selected,
  onSelect,
  terms,
  hit,
  onRest,
}: {
  recipe: RecipeSummary;
  /** Its letter when it's the first of its letter in A to Z order (the letters jump to it). */
  letter: string | undefined;
  wide: boolean;
  /** Today, the person's own ("2026-12-05"), for "Made 3 days ago". */
  today: string;
  selecting: boolean;
  selected: boolean;
  onSelect: (id: string, selected: boolean) => void;
  terms: string[];
  hit: SearchHit | undefined;
  onRest: (hash: string) => void;
}) {
  const titleId = `row-title-${recipe.id}`;
  const resting = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cover = recipe.cover?.hash ?? null;
  const rest = (event: { pointerType: string }) => {
    if (event.pointerType !== "mouse" || !cover) return;
    resting.current = setTimeout(() => onRest(cover), REST_MS);
  };
  const leave = () => {
    if (resting.current) clearTimeout(resting.current);
    resting.current = null;
  };
  const time = recipe.totalMinutes !== null ? minutesText(recipe.totalMinutes) : "";
  const title = recipe.title.trim();
  const body = (
    <>
      {recipe.cover ? (
        <PhotoImage
          hash={recipe.cover.hash}
          size="thumb"
          width={recipe.cover.width}
          height={recipe.cover.height}
          alt=""
          className={styles.thumb}
          framed
        />
      ) : (
        <span className={`${styles.thumb} ${styles.letter}`} aria-hidden="true">
          {title.charAt(0).toUpperCase()}
        </span>
      )}
      <span className={styles.main}>
        <span id={titleId} className={styles.title}>
          {recipe.draft ? (
            <>
              <span className={styles.tag}>Draft</span>
              <span className="visually-hidden">, </span>
            </>
          ) : null}
          {title ? <Highlight text={recipe.title} terms={terms} /> : "Untitled"}
        </span>
        {hit ? (
          <span className={styles.hit}>
            <span className={styles.hitField}>{hit.field}:</span>{" "}
            <Highlight text={hit.text} terms={terms} />
          </span>
        ) : null}
        {recipe.categories.length > 0 || recipe.addedBy ? (
          <span className={styles.cats}>
            {recipe.categories.join(", ")}
            {recipe.addedBy ? (
              <span className={styles.by}>
                {recipe.categories.length > 0 ? " · " : ""}
                {recipe.addedBy}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
      {wide ? (
        <>
          <span className={styles.col} data-col="time">
            {time}
          </span>
          <span className={styles.col} data-col="rating">
            <Stars rating={recipe.myRating ?? 0} />
          </span>
          <span className={styles.col} data-col="made">
            {recipe.draft ? "" : madeAgo(recipe.lastMadeOn, today)}
          </span>
          <span className={styles.col} data-col="favorite">
            {recipe.favorite ? <Heart /> : null}
          </span>
        </>
      ) : (
        <span className={styles.side}>
          {recipe.favorite ? <Heart /> : null}
          {time ? <span className={styles.sideTime}>{time}</span> : null}
        </span>
      )}
    </>
  );
  if (selecting) {
    return (
      <li data-recipe-id={recipe.id} data-letter={letter}>
        <label className={`${styles.row} ${selected ? styles.selected : ""}`}>
          <input
            type="checkbox"
            className={styles.check}
            checked={selected}
            aria-labelledby={titleId}
            onChange={(e) => onSelect(recipe.id, e.target.checked)}
          />
          {body}
        </label>
      </li>
    );
  }
  return (
    <li data-recipe-id={recipe.id} data-letter={letter}>
      <Link
        href={recipe.draft ? `/recipes/${recipe.id}/edit` : `/recipes/${recipe.id}`}
        className={styles.row}
        onPointerEnter={rest}
        onPointerLeave={leave}
      >
        {body}
      </Link>
    </li>
  );
});
