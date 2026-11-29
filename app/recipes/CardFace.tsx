import type { RecipeSummary } from "../sync/dbProtocol";
import type { SearchHit } from "../sync/search";
import { PhotoImage } from "../photos/PhotoImage";
import { minutesText } from "./format";
import { Highlight } from "./Highlight";
import listStyles from "./list.module.css";
import styles from "./recipes.module.css";

// What a recipe's card in the list shows (phase C5, U17 mockup): the cover photo or the first
// letter, the title, who added it, stars and time, and the categories. Shared by the recipe list
// and, since U24, Trash, so a recipe looks the same in both; since U27 part 3 also Drafts, with a
// tag on the cover ("Draft", "New recipe", "Changes not saved") and, for a new recipe with no title
// yet, "Untitled" and the start of what's typed. Since U28's link cards (owner's request
// 2026-11-29), also the recipe a line links to in the editor's link menu (the picture beside the
// words) and the finder's matches (smaller), so the right recipe can be told from another of the
// same name.

/** What a card needs to know about a recipe. */
export type CardRecipe = Pick<
  RecipeSummary,
  | "id"
  | "title"
  | "cover"
  | "addedBy"
  | "myRating"
  | "totalMinutes"
  | "categories"
  | "waiting"
  | "favorite"
>;

/**
 * How the card is laid out: `list`, the recipe list's card (the picture above the words);
 * `beside`, the picture beside the words (the editor's link menu); `row`, the same, smaller, as
 * one of several choices (the link finder). Beside and in a row, a favorite's heart sits on the
 * picture's corner.
 */
export type CardLook = "list" | "beside" | "row";

/** The classes that lay out the card's picture beside its words. */
const SIDE_LOOKS = {
  beside: { wrap: styles.besideWrap, cover: styles.besideCover, body: styles.besideBody },
  row: { wrap: styles.rowWrap, cover: styles.rowCover, body: styles.rowBody },
};

export function CardFace({
  recipe,
  terms = [],
  hit,
  titleId,
  tag,
  untitledHint,
  look = "list",
  coverSrc,
}: {
  recipe: CardRecipe;
  look?: CardLook | undefined;
  /** Where the cover's picture is, for a page with no sign-in (the editor test page's made-up
   *  recipes); without it, the cover's small copy comes from the account's photos. */
  coverSrc?: ((hash: string) => string) | undefined;
  /** A small white tag with a pencil on the cover's corner (U27 part 3's drafts); its id is
   *  `<titleId>-tag`, to name a card by its tag and title. The list's look only. */
  tag?: string | undefined;
  /** For a recipe with no title yet: what's typed so far, after "Untitled · ". */
  untitledHint?: string | null | undefined;
  /** What's being searched for, to mark in the card (phase C8). */
  terms?: string[];
  /** Where the search found it, when not in the title. */
  hit?: SearchHit | undefined;
  titleId: string;
}) {
  // Stars and time on one line (the dot stays with the time, so a line never ends on one), the
  // categories under them (U17 mockup).
  const stars = recipe.myRating ?? 0;
  const time = recipe.totalMinutes !== null ? minutesText(recipe.totalMinutes) : "";
  const side = look === "list" ? null : SIDE_LOOKS[look];
  const sideCover = side ? ` ${side.cover}` : "";
  const heart = recipe.favorite ? (
    <span className={`${listStyles.heart}${side ? ` ${styles.sideHeart}` : ""}`}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
      </svg>
      <span className="visually-hidden">Favorite</span>
    </span>
  ) : null;
  // The cover's small copy (phase D2); recipes without one keep their first letter.
  const cover = recipe.cover ? (
    coverSrc ? (
      <img
        src={coverSrc(recipe.cover.hash)}
        alt=""
        width={recipe.cover.width}
        height={recipe.cover.height}
        className={`${styles.coverStill} ${styles.coverPhoto}${sideCover}`}
      />
    ) : (
      <PhotoImage
        hash={recipe.cover.hash}
        size="thumb"
        width={recipe.cover.width}
        height={recipe.cover.height}
        alt=""
        className={`${styles.coverPhoto}${sideCover}`}
      />
    )
  ) : (
    <span className={`${styles.cover}${sideCover}`} aria-hidden="true">
      {recipe.title.trim().charAt(0).toUpperCase()}
    </span>
  );
  return (
    <>
      {side ? (
        // The picture with the heart on its corner, beside the words.
        <span className={`${styles.coverWrap} ${side.wrap}`}>
          {cover}
          {heart}
        </span>
      ) : tag ? (
        <span className={styles.coverWrap}>
          {cover}
          <span id={`${titleId}-tag`} className={styles.coverTag}>
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />
            </svg>
            <span className={styles.coverTagText}>{tag}</span>
            {/* Said after the tag, so a screen reader hears "Draft, Green Chile Stew". */}
            <span className="visually-hidden">,</span>
          </span>
        </span>
      ) : (
        cover
      )}
      <span className={`${styles.cardBody}${side ? ` ${side.body}` : ""}`}>
        <span
          id={titleId}
          className={`${styles.cardTitle} ${recipe.title.trim() ? "" : styles.untitledTitle}`}
        >
          {recipe.title.trim() ? (
            <Highlight text={recipe.title} terms={terms} />
          ) : (
            <>
              <span className={styles.untitled}>Untitled</span>
              {untitledHint ? <span className={styles.untitledHint}> · {untitledHint}</span> : null}
            </>
          )}
        </span>
        {hit ? (
          <span className={styles.cardHit}>
            <span className={styles.cardHitField}>{hit.field}:</span>{" "}
            <Highlight text={hit.text} terms={terms} />
          </span>
        ) : null}
        {recipe.addedBy ? <span className={styles.cardBy}>{recipe.addedBy}</span> : null}
        {stars > 0 || time ? (
          <span className={listStyles.cardFacts}>
            {stars > 0 ? (
              <span className={listStyles.stars}>
                <span aria-hidden="true">{"★".repeat(stars)}</span>
                <span className="visually-hidden">
                  {stars} {stars === 1 ? "star" : "stars"}
                </span>
              </span>
            ) : null}
            {stars > 0 && time ? (
              <span className={listStyles.nowrap}>
                {" "}
                · <span className={listStyles.time}>{time}</span>
              </span>
            ) : time ? (
              <span className={listStyles.time}>{time}</span>
            ) : null}
          </span>
        ) : null}
        {recipe.categories.length > 0 ? (
          <span className={styles.cardMeta}>
            {recipe.categories.map((path, i) => (
              <span key={path}>
                {i > 0 ? " " : ""}
                {/* Kept whole on its line, its comma with it; one too long for the card ends in
                    "…", the whole path shown on hover (and read out in full). */}
                <span className={listStyles.nowrap}>
                  <span className={listStyles.path} title={path}>
                    {path}
                  </span>
                  {i < recipe.categories.length - 1 ? "," : ""}
                </span>
              </span>
            ))}
          </span>
        ) : null}
        {recipe.waiting ? <span className={styles.cardMeta}>Not synced yet</span> : null}
      </span>
      {side ? null : heart}
    </>
  );
}

/** A recipe's card to look at, not a link or a button (U28's link menu): the list's card, framed
 *  the same way, with its picture beside its words. */
export function StillCard({
  recipe,
  titleId,
  coverSrc,
}: {
  recipe: CardRecipe;
  titleId: string;
  coverSrc?: ((hash: string) => string) | undefined;
}) {
  return (
    <div className={styles.stillCard} data-testid="recipe-card">
      <CardFace recipe={recipe} titleId={titleId} look="beside" coverSrc={coverSrc} />
    </div>
  );
}
