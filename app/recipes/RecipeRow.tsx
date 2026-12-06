import { memo, useRef, useState, type ReactNode } from "react";
import type { RecipeSummary } from "../sync/dbProtocol";
import type { SearchHit } from "../sync/search";
import { PhotoImage } from "../photos/PhotoImage";
import { Link } from "../router";
import type { ListColumn } from "../../shared/listColumns";
import { dayText, madeAgo, minutesText } from "./format";
import { Highlight } from "./Highlight";
import type { RowEditColumn } from "./RowEdits";
import { saveChange } from "./saveChange";
import styles from "./listRows.module.css";

// A recipe as a row of the list view (U43, owner's choices 2026-12-05: mockup A, "my eye doesn't
// feel overwhelmed"): a small photo, the title, its categories under it; then on a larger screen
// the person's own columns (part 2; Fennl's since part 3 are the time, the stars, the source and
// the heart), lined up down the list with no headings, each value saying what it is where it could
// be unclear ("Prep 10 min", "Serves 4"); on a phone just the time and the heart. Its letter (A to
// Z) is kept on it for the list's letters to jump to. Part 3 (owner's choices 2026-12-06): on a
// larger screen the stars and the heart are set with a click, the source links to its page, and a
// time, Serves or Last made opens a small box to change it (RowEdits.tsx).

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

/** A web address safe to link to (http or https), or null. */
function linkable(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** The source's name, or its site when only the address is known. */
function sourceText(recipe: RecipeSummary): string | null {
  const name = recipe.sourceName?.trim();
  if (name) return name;
  const url = linkable(recipe.sourceUrl);
  return url ? new URL(url).hostname.replace(/^www\./, "") : null;
}

/** What a column shows for a recipe, or null for nothing (a time the recipe doesn't give). */
function columnValue(column: ListColumn, recipe: RecipeSummary, today: string): ReactNode {
  const minutes = (value: number | null, before = "") =>
    value !== null ? `${before}${minutesText(value)}` : null;
  switch (column) {
    case "time":
      return minutes(recipe.totalMinutes);
    case "prep":
      return minutes(recipe.prepMinutes, "Prep ");
    case "cook":
      return minutes(recipe.cookMinutes, "Cook ");
    case "rating":
      return <Stars rating={recipe.myRating ?? 0} />;
    case "made":
      return recipe.draft ? null : madeAgo(recipe.lastMadeOn, today);
    case "serves":
      return recipe.servings !== null ? `Serves ${recipe.servings}` : null;
    case "source":
      return sourceText(recipe);
    case "added":
      return `Added ${dayText(recipe.createdAt.slice(0, 10))}`;
    case "favorite":
      return recipe.favorite ? <Heart /> : null;
  }
}

/** What a click on each value changes, for the words a screen reader says before it. */
const CHANGE_NAMES: Partial<Record<ListColumn, string>> = {
  time: "total time",
  prep: "prep time",
  cook: "cook time",
  serves: "serves",
  made: "last made",
};

/** Your stars, set with a click; the star already given, clicked again, clears them (U43 part 3). */
function StarPicker({
  rating,
  onRate,
}: {
  rating: number;
  onRate: (rating: number | null) => void;
}) {
  return (
    <span
      className={styles.starPicker}
      role="group"
      aria-label="Your stars"
      data-rated={rating > 0 ? "" : undefined}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={styles.starButton}
          data-on={n <= rating ? "" : undefined}
          aria-pressed={rating === n}
          // One stop for the Tab key (the stars given, or the first); ← and → move along them.
          tabIndex={n === (rating || 1) ? 0 : -1}
          onKeyDown={(event) => {
            const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
            if (!by) return;
            event.preventDefault();
            const next = event.currentTarget.parentElement?.children[n - 1 + by];
            if (next instanceof HTMLElement) next.focus();
          }}
          title={rating === n ? "Clear your stars" : `${n} ${n === 1 ? "star" : "stars"}`}
          onClick={() => onRate(rating === n ? null : n)}
        >
          <span aria-hidden="true">★</span>
          <span className="visually-hidden">
            {n} {n === 1 ? "star" : "stars"}
          </span>
        </button>
      ))}
    </span>
  );
}

/** The heart: filled for a favorite, an outline under the pointer otherwise (U43 part 3). */
function HeartButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={styles.heartButton}
      data-on={on ? "" : undefined}
      aria-pressed={on}
      title={on ? "A favorite of mine" : "Add to favorites"}
      onClick={onToggle}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill={on ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth={on ? 0 : 2}
        aria-hidden="true"
      >
        <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
      </svg>
      <span className="visually-hidden">Favorite</span>
    </button>
  );
}

export const RecipeRow = memo(function RecipeRow({
  recipe,
  letter,
  wide,
  columns,
  categories,
  today,
  selecting,
  selected,
  onSelect,
  editable,
  onEdit,
  terms,
  hit,
  onRest,
}: {
  recipe: RecipeSummary;
  /** Its letter when it's the first of its letter in A to Z order (the letters jump to it). */
  letter: string | undefined;
  wide: boolean;
  /** The columns shown on a larger screen, in order (those that fit the window). */
  columns: readonly ListColumn[];
  /** The categories under the title. */
  categories: boolean;
  /** Today, the person's own ("2026-12-05"), for "Made 3 days ago". */
  today: string;
  selecting: boolean;
  selected: boolean;
  onSelect: (id: string, selected: boolean) => void;
  /** Its values can be changed from the row (U43 part 3: a larger screen, editing allowed). */
  editable: boolean;
  /** A value clicked to change it: the box opens under it. */
  onEdit: (recipeId: string, column: RowEditColumn, anchor: HTMLElement) => void;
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
  // Stars and the heart show at once when changed here; the list catches up a moment later.
  const stored = { rating: recipe.myRating ?? 0, favorite: recipe.favorite };
  const [mine, setMine] = useState(stored);
  const [last, setLast] = useState(stored);
  if (stored.rating !== last.rating || stored.favorite !== last.favorite) {
    setLast(stored);
    setMine(stored);
  }
  const opinion = (fields: { rating?: number | null; favorite?: boolean }) => {
    setMine({
      rating: fields.rating !== undefined ? (fields.rating ?? 0) : mine.rating,
      favorite: fields.favorite ?? mine.favorite,
    });
    void saveChange({ kind: "opinion", recipeId: recipe.id, fields, changedAt: Date.now() });
  };
  const time = recipe.totalMinutes !== null ? minutesText(recipe.totalMinutes) : "";
  const title = recipe.title.trim();
  const href = recipe.draft ? `/recipes/${recipe.id}/edit` : `/recipes/${recipe.id}`;
  const changing = editable && wide && !selecting && !recipe.draft;

  const cell = (column: ListColumn): ReactNode => {
    if (selecting) return columnValue(column, recipe, today);
    if (column === "source") {
      const text = sourceText(recipe);
      const url = linkable(recipe.sourceUrl);
      return url && text ? (
        <a className={styles.sourceLink} href={url} target="_blank" rel="noreferrer noopener">
          {text}
          <span aria-hidden="true"> ↗</span>
          <span className="visually-hidden"> (the recipe&rsquo;s page)</span>
        </a>
      ) : (
        <span className={styles.clip}>{text}</span>
      );
    }
    if (!changing) return columnValue(column, recipe, today);
    if (column === "rating") {
      return <StarPicker rating={mine.rating} onRate={(rating) => opinion({ rating })} />;
    }
    if (column === "favorite") {
      return (
        <HeartButton on={mine.favorite} onToggle={() => opinion({ favorite: !mine.favorite })} />
      );
    }
    const change = CHANGE_NAMES[column];
    if (!change) return columnValue(column, recipe, today);
    const value = columnValue(column, recipe, today);
    return (
      <button
        type="button"
        className={styles.valueButton}
        data-empty={value ? undefined : ""}
        aria-haspopup="dialog"
        aria-label={`Change ${change}${typeof value === "string" ? `, ${value}` : ""}`}
        onClick={(event) => onEdit(recipe.id, column as RowEditColumn, event.currentTarget)}
      >
        {value ?? "Add"}
      </button>
    );
  };

  const titleWords = (
    <>
      {recipe.draft ? (
        <>
          <span className={styles.tag}>Draft</span>
          <span className="visually-hidden">, </span>
        </>
      ) : null}
      {title ? <Highlight text={recipe.title} terms={terms} /> : "Untitled"}
    </>
  );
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
        {selecting ? (
          <span id={titleId} className={styles.title}>
            {titleWords}
          </span>
        ) : (
          // The title is the link, stretched over the whole row; the values that can be
          // clicked sit above it.
          <Link id={titleId} href={href} className={`${styles.title} ${styles.titleLink}`}>
            {titleWords}
          </Link>
        )}
        {hit ? (
          <span className={styles.hit}>
            <span className={styles.hitField}>{hit.field}:</span>{" "}
            <Highlight text={hit.text} terms={terms} />
          </span>
        ) : null}
        {(categories && recipe.categories.length > 0) || recipe.addedBy ? (
          <span className={styles.cats}>
            {categories ? recipe.categories.join(", ") : null}
            {recipe.addedBy ? (
              <span className={styles.by}>
                {categories && recipe.categories.length > 0 ? " · " : ""}
                {recipe.addedBy}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
      {wide ? (
        columns.map((column) => (
          <span key={column} className={styles.col} data-col={column}>
            {cell(column)}
          </span>
        ))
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
      <div
        className={`${styles.row} ${styles.linked}`}
        onPointerEnter={rest}
        onPointerLeave={leave}
      >
        {body}
      </div>
    </li>
  );
});
