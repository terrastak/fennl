import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { noteLines, type NoteLine } from "../../shared/noteLines";
import { bakeNote } from "../../shared/pans";
import { stepNumbersOf } from "../../shared/stepNumbers";
import { isCard, type PrintOptions } from "../../shared/print";
import {
  NUTRIENTS,
  type DirectionStep,
  type IngredientLine,
  type NoteLink,
  type Nutrient,
} from "../../shared/recipe";
import { showIngredient, type ShownLine } from "../../shared/scale";
import type { StepIngredientsChoice } from "../../shared/stepAmounts";
import { firstName, sourceLine, stars } from "../recipes/format";
import { noteDay } from "../recipes/notes";
import { showStepText, stepTexts } from "../recipes/stepText";
import { shownUses, usesByStep, type ShownUse } from "../recipes/stepUses";
import { PhotoImage } from "../photos/PhotoImage";
import type { PhotoSize } from "../photos/cache";
import type { PrintSet, PrintedRecipe } from "../sync/dbProtocol";
import { fitOne, fitStyle, type Fitted } from "./fitToPage";
import { factsLine, printScale, scaleLine } from "./printing";
import { qrCode, recipeAddress } from "./qr";
import styles from "./print.module.css";
import { lineLinkIds } from "../../shared/wordLinks";

// The printed page (phase F6): recipes as they go on paper, in the layout chosen, with the app's
// menus and buttons nowhere. Always dark ink on white, whatever the screen's colours; amounts
// Fennl changed are in bold, since highlight colours often don't print.

const NUTRIENT_NAMES: Record<Nutrient, string> = {
  calories: "Calories",
  fat: "Fat",
  saturatedFat: "Saturated fat",
  carbohydrates: "Carbohydrates",
  fiber: "Fiber",
  sugar: "Sugar",
  protein: "Protein",
  sodium: "Sodium",
  cholesterol: "Cholesterol",
};

/** A gap typed before a line (U28), shown as a little space; none at the top of a group. */
const gapAt = (line: IngredientLine | DirectionStep, index: number) =>
  line.gapBefore && index > 0 ? "" : undefined;

/** Lines grouped under their headings (a list may start without one). */
function sections<T extends IngredientLine | DirectionStep>(lines: readonly T[]) {
  const groups: { heading: string | null; key: string; items: T[] }[] = [];
  for (const line of lines) {
    if (line.heading) groups.push({ heading: line.text, key: line.id, items: [] });
    else {
      const last = groups[groups.length - 1];
      if (last) last.items.push(line);
      else groups.push({ heading: null, key: "start", items: [line] });
    }
  }
  return groups;
}

/**
 * A note as printed (U28): paragraphs at blank lines, a line ending in a colon bold, and a linked
 * line followed by the recipe it links to (`see`). A signed note's signature ends its last
 * paragraph.
 */
function NoteText({
  text,
  links,
  see,
  className,
  signature,
}: {
  text: string;
  links: readonly NoteLink[] | null | undefined;
  see: (recipeId: string) => ReactNode;
  className?: string | undefined;
  signature?: ReactNode;
}) {
  const paragraphs: NoteLine[][] = [];
  let open: NoteLine[] | null = null;
  for (const line of noteLines(text, links)) {
    if (line.blank) open = null;
    else if (open) open.push(line);
    else paragraphs.push((open = [line]));
  }
  return (
    <>
      {paragraphs.map((lines, i) => (
        <p key={i} className={className}>
          {lines.map((line, j) => (
            <Fragment key={j}>
              {j > 0 ? <br /> : null}
              {line.heading ? <strong>{line.text.trim()}</strong> : line.text.trim()}
              {lineLinkIds(line).map((target) => (
                <Fragment key={target}>{see(target)}</Fragment>
              ))}
            </Fragment>
          ))}
          {signature && i === paragraphs.length - 1 ? <> {signature}</> : null}
        </p>
      ))}
    </>
  );
}

/** A line's words, the amounts Fennl changed (or put in a step, U70) in bold. */
function Shown({ line }: { line: ShownLine }) {
  return (
    <>
      {line.pieces.map((piece, i) =>
        piece.changed || piece.added ? (
          <strong key={i} className={piece.added ? styles.added : undefined}>
            {piece.text}
          </strong>
        ) : (
          <span key={i}>{piece.text}</span>
        ),
      )}
    </>
  );
}

function QrCode({ recipeId, title }: { recipeId: string; title: string }) {
  const address = recipeAddress(window.location.origin, recipeId);
  const { size, path } = qrCode(address);
  return (
    <figure className={styles.qr} data-address={address}>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`QR code: opens ${title} in Fennl`}
        shapeRendering="crispEdges"
      >
        <rect width={size} height={size} className={styles.qrPaper} />
        <path d={path} className={styles.qrInk} />
      </svg>
      <figcaption>Scan to open in Fennl</figcaption>
    </figure>
  );
}

// What each step uses, once a recipe: a booklet's are drawn again as choices change, and for Fit
// to page a second time out of sight.
const usesOf = new WeakMap<PrintedRecipe, ReturnType<typeof usesByStep>>();

function stepUses(item: PrintedRecipe) {
  const known = usesOf.get(item);
  if (known) return known;
  const titles = Object.fromEntries(
    Object.entries(item.links).map(([id, title]) => [id, { title }]),
  );
  const uses = usesByStep(item.recipe.ingredients, item.recipe.directions, titles);
  usesOf.set(item, uses);
  return uses;
}

/** The ingredients a step uses, in a small list under it (U70), as on the recipe page. */
function StepList({ uses }: { uses: readonly ShownUse[] }) {
  if (uses.length === 0) return null;
  return (
    <ul className={styles.stepUses}>
      {uses.map((use) => (
        <li key={use.key}>
          <Shown line={use.line} />
          {use.from ? ` from step ${use.from.number}` : ""}
          {use.unsure ? ` (${use.unsure.short})` : ""}
        </li>
      ))}
    </ul>
  );
}

/** Under a step with its amounts in its text: those with no clear place in it. */
function StepAlso({ also }: { also: readonly ShownUse[] }) {
  if (also.length === 0) return null;
  return (
    <p className={styles.stepAlso}>
      Also:{" "}
      {also.map((use, i) => (
        <Fragment key={use.key}>
          {i > 0 ? " · " : ""}
          <Shown line={use.line} />
          {use.unsure ? ` (${use.unsure.short})` : ""}
        </Fragment>
      ))}
    </p>
  );
}

interface RecipeProps {
  item: PrintedRecipe;
  options: PrintOptions;
  /** How the steps show the ingredients they use (U70). */
  steps: StepIngredientsChoice;
  units: Parameters<typeof printScale>[1];
  hideNutrition: boolean;
  name: (userId: string) => string;
  photoSize: PhotoSize;
  /** The recipe printed right after this one, to say "recipe follows" on a line linking to it. */
  next: PrintedRecipe | undefined;
  /** The title of the recipe this one is printed for, when it came in by a link. */
  usedIn: string | null;
  /** Fit to page: the recipe's text size (1 is Standard). */
  fit?: number | undefined;
  /** Before its heading's id, so the out-of-sight copy measured for Fit to page has its own. */
  idPrefix?: string;
}

function Recipe({
  item,
  options,
  steps,
  units,
  hideNutrition,
  name,
  photoSize,
  next,
  usedIn,
  fit,
  idPrefix = "",
}: RecipeProps) {
  const { recipe } = item;
  const scale = printScale(recipe, units);
  const said = scaleLine(scale);
  const facts = factsLine(recipe, scale);
  const card = isCard(options.layout);
  const note = scale.pans ? bakeNote(recipe, scale.pans, scale.factor) : null;
  const rated = item.opinions.filter((o) => o.rating !== null);
  const signed = item.notes.filter((n) => n.text.trim());
  const nutrition = recipe.nutrition;
  const nutrients = nutrition
    ? (Object.keys(NUTRIENTS) as Nutrient[]).filter((k) => nutrition.perServing[k] !== undefined)
    : [];
  const showNutrition =
    options.nutrition && !hideNutrition && nutrition && (nutrients.length > 0 || nutrition.text);
  const source = sourceLine(recipe.source);
  const groups = sections(recipe.directions);
  // Headings and lines that are only a link have no number (U49).
  const numbers = stepNumbersOf(recipe.directions);
  const uses = steps === "off" ? null : stepUses(item);
  const texts =
    uses && steps === "text" ? stepTexts(uses, recipe.ingredients, recipe.directions, scale) : null;
  const listed = (step: DirectionStep) =>
    shownUses(
      (uses?.get(step.id) ?? []).map(({ use }) => use),
      { step, lines: recipe.ingredients, steps: recipe.directions, scaling: scale, capital: true },
    );
  // A linked recipe printed later in this printout follows straight after: say so.
  const follows = (id: string) => next?.recipe.id === id && next.linkedFrom === recipe.id;
  /** After a linked line: the recipe it links to, when it's here to name. */
  const see = (id: string) =>
    item.links[id] !== undefined ? (
      <span className={styles.see}>
        {" "}
        {follows(id) ? "(recipe follows)" : `(see ${item.links[id]})`}
      </span>
    ) : null;

  return (
    <article
      className={styles.recipe}
      aria-labelledby={`${idPrefix}print-${recipe.id}`}
      data-recipe={recipe.id}
      style={fit === undefined ? undefined : (fitStyle(fit) as CSSProperties)}
    >
      <header className={styles.head}>
        <div className={styles.headText}>
          {usedIn ? <p className={styles.usedIn}>Used in {usedIn}</p> : null}
          {recipe.source.kind === "person" && recipe.source.name ? (
            <p className={styles.byPerson}>{recipe.source.name}</p>
          ) : null}
          <h2 id={`${idPrefix}print-${recipe.id}`} className={styles.title}>
            {recipe.title || "Untitled"}
          </h2>
          {recipe.description.trim() && !card ? (
            <p className={styles.headnote}>{recipe.description}</p>
          ) : null}
          {facts.length > 0 ? <p className={styles.facts}>{facts.join(" · ")}</p> : null}
          {said ? <p className={styles.scaled}>{said}</p> : null}
          {options.household && rated.length > 0 ? (
            <p className={styles.stars}>
              {rated.map((o, i) => (
                <span key={o.userId}>
                  {i > 0 ? " · " : ""}
                  <span aria-hidden="true">{stars(o.rating ?? 0)}</span>
                  <span className="visually-hidden">{o.rating} out of 5 stars from</span>{" "}
                  {name(o.userId)}
                </span>
              ))}
            </p>
          ) : null}
        </div>
        {options.photo && !card && item.cover ? (
          <PhotoImage
            hash={item.cover.imageHash}
            size={photoSize}
            width={item.cover.width}
            height={item.cover.height}
            alt=""
            fit="cover"
            className={styles.photo}
          />
        ) : null}
        {options.qr ? <QrCode recipeId={recipe.id} title={recipe.title} /> : null}
      </header>

      <div className={styles.body}>
        <section className={styles.ingredients}>
          <h3 className={styles.part}>Ingredients</h3>
          {sections(recipe.ingredients).map((group) => (
            <div key={group.key} className={styles.group}>
              {group.heading ? <h4 className={styles.subheading}>{group.heading}</h4> : null}
              {group.items.length > 0 ? (
                <ul className={styles.list}>
                  {group.items.map((line, j) => (
                    <li key={line.id} data-gap={gapAt(line, j)}>
                      <Shown line={showIngredient(line.text, scale, scale.held.has(line.id))} />
                      {lineLinkIds(line).map((target) => (
                        <Fragment key={target}>{see(target)}</Fragment>
                      ))}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
        </section>

        <section className={styles.method}>
          <h3 className={styles.part}>Directions</h3>
          {groups.map((group) => (
            <div key={group.key} className={styles.group}>
              {group.heading ? <h4 className={styles.subheading}>{group.heading}</h4> : null}
              {group.items.length > 0 ? (
                <ol className={styles.steps}>
                  {group.items.map((step, j) => (
                    <li
                      key={step.id}
                      data-gap={gapAt(step, j)}
                      value={numbers.get(step.id)}
                      data-unnumbered={numbers.has(step.id) ? undefined : ""}
                    >
                      <Shown
                        line={showStepText(
                          step.text,
                          0,
                          step.text.length,
                          texts?.get(step.id)?.added ?? [],
                          scale,
                        )}
                      />
                      {/* A step linked to a recipe (U27), named as an ingredient's link is. */}
                      {lineLinkIds(step).map((target) => (
                        <Fragment key={target}>{see(target)}</Fragment>
                      ))}
                      {steps === "under" ? <StepList uses={listed(step)} /> : null}
                      <StepAlso also={texts?.get(step.id)?.also ?? []} />
                      {note?.stepId === step.id ? (
                        <p className={styles.suggestion}>
                          <strong>Fennl&rsquo;s suggestion:</strong> {note.text}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              ) : null}
            </div>
          ))}
        </section>
      </div>

      {options.notes && (recipe.notes.trim() || signed.length > 0) ? (
        <section className={styles.notes}>
          <h3 className={styles.part}>Notes</h3>
          {recipe.notes.trim() ? (
            <NoteText text={recipe.notes} links={recipe.noteLinks} see={see} />
          ) : null}
          {signed.map((n) => (
            <NoteText
              key={n.id}
              text={n.text}
              links={n.links}
              see={see}
              className={styles.signed}
              signature={
                <span className={styles.signature}>
                  {name(n.userId)}, {noteDay(new Date(n.writtenAt))}
                </span>
              }
            />
          ))}
        </section>
      ) : null}

      {showNutrition && nutrition ? (
        <section className={styles.nutrition}>
          <h3 className={styles.part}>Nutrition per serving</h3>
          {nutrients.length > 0 ? (
            <p>
              {nutrients
                .map((k) => `${NUTRIENT_NAMES[k]} ${nutrition.perServing[k]} ${NUTRIENTS[k]}`)
                .join(" · ")}
            </p>
          ) : null}
          {nutrition.text ? <p>{nutrition.text}</p> : null}
        </section>
      ) : null}

      {source || recipe.source.url || item.categories.length > 0 ? (
        <footer className={styles.foot}>
          {source || recipe.source.url ? (
            <p>Source: {[source, recipe.source.url].filter(Boolean).join(", ")}</p>
          ) : null}
          {item.categories.length > 0 ? (
            <p className={styles.categories}>{item.categories.join(" · ")}</p>
          ) : null}
        </footer>
      ) : null}
    </article>
  );
}

/** Recipes as printed, with a contents page at the front of a booklet when asked for. */
export function Printout({
  set,
  options,
  steps,
  units,
  hideNutrition,
  photoSize,
  onFitted,
}: {
  set: PrintSet;
  options: PrintOptions;
  /** How the steps show the ingredients they use: chosen for printing, or as on screen. */
  steps: StepIngredientsChoice;
  units: RecipeProps["units"];
  hideNutrition: boolean;
  photoSize: PhotoSize;
  /** Fit to page: called with the titles of the recipes that still need more than one page. */
  onFitted?: (tooLong: string[]) => void;
}) {
  const names = new Map(set.members.map((m) => [m.userId, firstName(m.name)]));
  const name = (userId: string) => names.get(userId) ?? "Someone";
  const titles = new Map(set.recipes.map((r) => [r.recipe.id, r.recipe.title]));
  const contents = options.contents && set.recipes.length > 1;

  // Fit to page (owner's choice 2026-12-22): each recipe measured in a copy out of sight, before
  // the page is drawn, so the preview never shows it at the wrong size first.
  const fitting = options.layout === "fit";
  const measure = useRef<HTMLDivElement>(null);
  const [fitted, setFitted] = useState<ReadonlyMap<string, Fitted>>(new Map());
  const reported = useRef(onFitted);
  useLayoutEffect(() => {
    reported.current = onFitted;
  });
  // Measured again once the fonts are in, if they weren't when it was first measured.
  const [fontsIn, setFontsIn] = useState(
    () => typeof document === "undefined" || document.fonts?.status !== "loading",
  );
  useEffect(() => {
    if (!fitting || fontsIn) return;
    let live = true;
    void document.fonts.ready.then(() => live && setFontsIn(true));
    return () => {
      live = false;
    };
  }, [fitting, fontsIn]);
  useLayoutEffect(() => {
    if (!fitting || !measure.current) return;
    const next = new Map<string, Fitted>();
    for (const element of measure.current.querySelectorAll<HTMLElement>("[data-recipe]")) {
      if (element.dataset.recipe) next.set(element.dataset.recipe, fitOne(element));
    }
    setFitted(next);
    reported.current?.(
      set.recipes
        .filter((r) => next.get(r.recipe.id)?.fits === false)
        .map((r) => r.recipe.title || "Untitled"),
    );
  }, [fitting, set, options, steps, units, hideNutrition, fontsIn]);

  const recipeProps = (item: PrintedRecipe, i: number) => ({
    item,
    options,
    steps,
    units,
    hideNutrition,
    name,
    photoSize,
    next: set.recipes[i + 1],
    usedIn: item.linkedFrom ? (titles.get(item.linkedFrom) ?? null) : null,
  });

  return (
    <div className={styles.paper} data-layout={options.layout} data-columns={options.columns}>
      {fitting
        ? createPortal(
            <div ref={measure} className={styles.measure} aria-hidden="true" inert>
              <div className={styles.paper} data-layout="fit" data-columns={options.columns}>
                {set.recipes.map((item, i) => (
                  <Recipe key={item.recipe.id} {...recipeProps(item, i)} idPrefix="measure-" />
                ))}
              </div>
            </div>,
            document.body,
          )
        : null}
      {contents ? (
        <nav className={styles.contents} aria-labelledby="print-contents">
          <h2 id="print-contents" className={styles.title}>
            Contents
          </h2>
          <ol>
            {set.recipes.map((r) => (
              <li key={r.recipe.id}>
                {r.recipe.title || "Untitled"}
                {r.linkedFrom ? (
                  <span className={styles.see}> (used in {titles.get(r.linkedFrom)})</span>
                ) : null}
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      {set.recipes.map((item, i) => (
        <Recipe
          key={item.recipe.id}
          {...recipeProps(item, i)}
          fit={fitting ? (fitted.get(item.recipe.id)?.fit ?? 1) : undefined}
        />
      ))}
    </div>
  );
}
