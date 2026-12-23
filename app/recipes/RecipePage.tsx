import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  CATEGORY_SEPARATOR,
  NUTRIENTS,
  RECIPE_RULES,
  type DirectionStep,
  type IngredientLine,
  type NoteLink,
  type Nutrient,
  type NutritionSource,
  type Recipe,
} from "../../shared/recipe";
import { bakeNote, panName } from "../../shared/pans";
import { showIngredient } from "../../shared/scale";
import { stepNumbersOf } from "../../shared/stepNumbers";
import { lineLinkIds } from "../../shared/wordLinks";
import type { OpinionChange, SyncChange } from "../../shared/sync";
import { RECIPES_STAY, restoreBlockedText } from "../limits/limitText";
import { reportRefused } from "../limits/reportRefused";
import { useAddBlocked, useUsage } from "../limits/useLimits";
import { guardLeaving, navigate, queryParam } from "../navigation";
import { Link } from "../router";
import type { Member, RecipeDetail } from "../sync/dbProtocol";
import { RecipeCategories } from "../categories/RecipeCategories";
import { noteChanged, noteDate, noteDay, noteFrom, noteToSave } from "./notes";
import { NoteText } from "./NoteText";
import { LazyListEditor } from "./listEditor/LazyListEditor";
import { noteLinkRows, noteWordLinkSpans } from "./listEditor/lineLooks";
import { TextHistory } from "./listEditor/textHistory";
import { useLinkTargets } from "./useLinkTargets";
import { Gallery, Originals } from "../photos/Gallery";
import { usePainting } from "../photos/painting";
import { canEdit } from "../sync/status";
import { activeSyncClient, useDrafts, useRecipe, useSyncStatus } from "../sync/useSync";
import { PrintCopy } from "../print/PrintCopy";
import { KeepScreenOn, KeepScreenOnWhy } from "../cook/KeepScreenOn";
import { useKeepScreenOn } from "../cook/useKeepScreenOn";
import { EarlierVersion } from "./EarlierVersion";
import { useHideNutrition } from "./nutritionSetting";
import { Suggestion } from "./PanControls";
import { StepAlso, StepIngredientsSwitch, StepNumber, StepUsesList } from "./StepIngredients";
import { useStepIngredients } from "./stepIngredientsSetting";
import { showStepText, stepTexts } from "./stepText";
import { toggled, usesByStep } from "./stepUses";
import { BrokenWordLinks, LinkedWords, MissingWordLinks, StepLink, SubRecipe } from "./SubRecipe";
import { stepParts } from "../timers/stepParts";
import { TimeLink } from "../timers/TimeLink";
import { markStep } from "../timers/timersView";
import { RunTogetherNote } from "./RunTogetherNote";
import { saveChange } from "./saveChange";
import { ScaledLine, ServingsBar, ShownText } from "./ScaleControls";
import { AS_WRITTEN, useScaleProblems, useScaling, type Scaling } from "./scaling";
import { DraftStrip } from "./drafts/DraftStrip";
import { siteOf } from "../import/autoSave";
import { SavedStrip } from "../import/SavedStrip";
import { LaptopIcon } from "./LaptopIcon";
import { HistoryPanel, VersionView } from "./History";
import { historyView, useHistory } from "./useHistory";
import { useLibrary } from "./libraryContext";
import { LAPTOP_ICONS } from "./laptopIcons";
import { usePointer } from "./usePointer";
import { noteTrashed } from "./trashNotice";
import { RowEditBox } from "./RowEdits";
import {
  dayText,
  firstName,
  lastMade,
  localDay,
  namesText,
  sourceCredit,
  stars,
  timeText,
  trashText,
} from "./format";
import styles from "./recipes.module.css";

// A recipe, laid out for reading (phase C5). Everyone's ratings and favorites show only when
// someone has given one (CLAUDE.md, "Recipe ownership in households"), and "Last made" is shared
// by the household, with a "Made it" button. Notes are one section (U7): the recipe's own, then
// each note added in Fennl, signed and dated. "Edit recipe" opens the editor.

async function save(change: SyncChange): Promise<boolean> {
  try {
    await activeSyncClient()?.save(change);
    return true;
  } catch {
    return false;
  }
}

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

const NUTRITION_FROM: Record<NutritionSource, string> = {
  manual: "Entered by hand.",
  paprika: "From Paprika.",
  website: "From the recipe's website.",
  ai: "Read from the recipe by AI; check before relying on it.",
};

const WIDE = "(min-width: 900px)";

/** Whether the screen is wide enough for the sidebar layout (where the painting shows). */
function useWide(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

const { play: PLAY, calendar: CALENDAR, pen: PEN, plus: PLUS, undo: UNDO } = LAPTOP_ICONS;

/**
 * The painting of the cover behind the top of the page, on wide screens only (owner's choice
 * 2026-10-24: on a phone the photo itself fades into the page instead). It fades out gently, so
 * there's no edge where it ends.
 */
function Painting({ hash }: { hash: string }) {
  const wide = useWide();
  const url = usePainting(wide ? hash : null);
  if (!url) return null;
  return (
    <div className={styles.painting} aria-hidden="true">
      <img src={url} alt="" />
    </div>
  );
}

/** Lines grouped under their headings (a list may start without one). */
function sections<T extends IngredientLine | DirectionStep>(lines: T[]) {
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

function Facts({ recipe, scaling }: { recipe: Recipe; scaling: Scaling }) {
  // How many it serves or makes is said once, with the ingredients (owner's choice 2026-10-25);
  // scaled for another pan, the pan is said here.
  const yourPan = scaling.pans ? panName(scaling.pans.yours) : null;
  const facts = [
    ["Prep", timeText(recipe.times.prep)],
    ["Cook", timeText(recipe.times.cook)],
    ["Total", timeText(recipe.times.total)],
    ["Pan", yourPan ? `Your ${yourPan}` : null],
    [
      "Difficulty",
      recipe.difficultyText ??
        (recipe.difficulty
          ? recipe.difficulty[0]?.toUpperCase() + recipe.difficulty.slice(1)
          : null),
    ],
  ].filter((fact): fact is [string, string] => Boolean(fact[1]));
  if (facts.length === 0) return null;
  return (
    <dl className={styles.facts}>
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {label === "Pan" ? (
              <ShownText line={{ pieces: [{ text: value, changed: true }], changed: true }} />
            ) : (
              value
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A category above the title, each level its own link to the recipe list filtered to it:
 * "Desserts" shows every dessert, "Cakes" only Desserts › Cakes (owner's choice 2026-10-25).
 */
function CategoryPath({ path }: { path: string }) {
  const names = path.split(CATEGORY_SEPARATOR);
  return (
    <>
      {names.map((name, i) => {
        const upTo = names.slice(0, i + 1).join(CATEGORY_SEPARATOR);
        return (
          <span key={upTo}>
            {i > 0 ? <span aria-hidden="true"> › </span> : null}
            <Link
              href={`/?category=${encodeURIComponent(upTo)}`}
              aria-label={i > 0 ? upTo : undefined}
            >
              {name}
            </Link>
          </span>
        );
      })}
    </>
  );
}

/**
 * "Change" beside the categories above the title, or "Add a category" when there are none: the
 * editor's categories in a small window, each change saved straight away (owner's choice
 * 2026-10-25).
 */
function ChangeCategories({
  recipeId,
  any,
  disabled,
}: {
  recipeId: string;
  any: boolean;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const laptop = usePointer();
  const label = any ? (
    <>
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 20h4L19 9l-4-4L4 16z" />
      </svg>
      Change<span className="visually-hidden"> categories</span>
    </>
  ) : (
    <>
      <span aria-hidden="true">+ </span>Add a category
    </>
  );
  // On a laptop, the editor's panel of categories to tick (owner's choice 2026-12-05: "they
  // should stay consistent with one another"); a phone keeps the window with its box, as its
  // editor does.
  if (laptop) {
    return (
      <RecipeCategories
        recipeId={recipeId}
        disabled={disabled}
        flyoutButton={{ content: label, className: styles.categoryChange ?? "" }}
      />
    );
  }
  return (
    <>
      <button
        type="button"
        className={styles.categoryChange}
        disabled={disabled}
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          // With categories already, the window itself has the focus, not "Add a category" (first
          // since 2026-12-05), whose list would open over the chips.
          if (any) dialog.current?.focus();
        }}
      >
        {label}
      </button>
      <dialog
        ref={dialog}
        className={styles.adjust}
        aria-labelledby="recipe-categories-title"
        tabIndex={-1}
      >
        <RecipeCategories recipeId={recipeId} disabled={disabled} />
        <div className={styles.adjustButtons}>
          <button type="button" className={styles.primary} onClick={() => dialog.current?.close()}>
            Done
          </button>
        </div>
      </dialog>
    </>
  );
}

/** Where the recipe came from, linked to its own page when Fennl knows it (owner's choices 2026-10-25). */
function SourceLink({ recipe }: { recipe: Recipe }) {
  const credit = sourceCredit(recipe.source);
  if (!credit) return null;
  return credit.url ? (
    <a className={styles.source} href={credit.url} target="_blank" rel="noreferrer noopener">
      {credit.text}
      <span aria-hidden="true"> ↗</span>
      <span className="visually-hidden"> (the recipe&rsquo;s page)</span>
    </a>
  ) : (
    <span className={styles.source}>{credit.text}</span>
  );
}

/**
 * The line under the title (owner's choices 2026-10-25): your stars and heart, set right there,
 * the household's stars and favorites, who added it, and where it came from.
 */
function Meta({ detail, name, shared, me, editable }: Props & { me: string; editable: boolean }) {
  const recipeId = detail.recipe.id;
  const mine = detail.opinions.find((o) => o.userId === me);
  const stored = { rating: mine?.rating ?? null, favorite: mine?.favorite ?? false };
  // Shown straight away when changed here; the local copy catches up a moment later.
  const [shown, setShown] = useState(stored);
  const [last, setLast] = useState(stored);
  if (stored.rating !== last.rating || stored.favorite !== last.favorite) {
    setLast(stored);
    setShown(stored);
  }
  const rating = shown.rating;
  const choose = (fields: { rating?: number | null; favorite?: boolean }) => {
    setShown({ ...shown, ...fields });
    void saveOpinion(recipeId, fields);
  };
  const others = detail.opinions.filter((o) => o.userId !== me);
  const rated = others.filter((o) => o.rating !== null);
  const favorites = others.filter((o) => o.favorite).map((o) => name(o.userId));

  return (
    <div className={styles.meta}>
      <fieldset className={styles.rating} disabled={!editable}>
        <legend className="visually-hidden">Your rating</legend>
        <div className={styles.ratingStars}>
          {RATINGS.map((n) => (
            <label
              key={n}
              className={n <= (rating ?? 0) ? styles.starOn : styles.starOff}
              title={`${n} ${n === 1 ? "star" : "stars"}`}
            >
              <input
                type="radio"
                name="rating"
                className="visually-hidden"
                checked={rating === n}
                onChange={() => choose({ rating: n })}
                // The star already chosen, chosen again: no rating.
                onClick={() => {
                  if (rating === n) choose({ rating: null });
                }}
              />
              <span aria-hidden="true">★</span>
              <span className="visually-hidden">
                {n} {n === 1 ? "star" : "stars"}
              </span>
            </label>
          ))}
          <label className={styles.noRating}>
            <input
              type="radio"
              name="rating"
              className="visually-hidden"
              checked={rating === null}
              onChange={() => choose({ rating: null })}
            />
            No rating
          </label>
        </div>
      </fieldset>
      <label className={styles.heart} title="A favorite of mine">
        <input
          type="checkbox"
          className="visually-hidden"
          checked={shown.favorite}
          disabled={!editable}
          onChange={(e) => choose({ favorite: e.target.checked })}
        />
        <span aria-hidden="true">{shown.favorite ? "♥" : "♡"}</span>
        <span className="visually-hidden">A favorite of mine</span>
      </label>
      {rated.map((o) => (
        <span key={o.userId} className={styles.metaItem}>
          <span className={styles.stars} aria-hidden="true">
            {stars(o.rating ?? 0)}
          </span>
          <span className="visually-hidden">{o.rating} out of 5 stars from</span> {name(o.userId)}
        </span>
      ))}
      {favorites.length > 0 ? (
        <span className={styles.metaItem}>
          <span aria-hidden="true">♥ </span>
          {shared ? `A favorite of ${namesText(favorites)}` : "A favorite"}
        </span>
      ) : null}
      {shared ? (
        <span className={styles.metaItem}>Added by {name(detail.recipe.ownerUserId)}</span>
      ) : null}
      <SourceLink recipe={detail.recipe} />
    </div>
  );
}

/**
 * The recipe's introduction, a few lines of it with More for the rest (owner's choice
 * 2026-10-25); a short one takes only the room it needs.
 */
function Headnote({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const observer = new ResizeObserver(() => setLong(el.scrollHeight > el.clientHeight + 1));
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, open]);
  return (
    <>
      <p
        ref={ref}
        id="recipe-headnote"
        className={`${styles.headnote} ${open ? "" : styles.clamped}`}
      >
        {text}
      </p>
      {long ? (
        <button
          type="button"
          className={styles.moreButton}
          aria-expanded={open}
          aria-controls="recipe-headnote"
          onClick={() => setOpen(!open)}
        >
          {open ? "Less" : "More"}
        </button>
      ) : null}
    </>
  );
}

/**
 * Last made (owner's choice 2026-12-07, option B): one button saying when the recipe was last made
 * ("Last made Nov 15", "Not made yet"), opening the list's Last made choices under it: I made it
 * today, Pick another day… and Remove <day>. Nothing about it looks done until it is.
 */
function MadeIt({ detail, name, shared, editable }: Props & { editable: boolean }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const today = localDay();
  const last = lastMade(detail.made);
  const when = last ? (last.madeOn === today ? "today" : dayText(last.madeOn)) : null;
  return (
    <div className={styles.made}>
      <button
        type="button"
        className={styles.secondary}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
        disabled={!editable}
      >
        <LaptopIcon path={CALENDAR} />
        {last ? `Last made ${when}${shared ? ` by ${name(last.userId)}` : ""}` : "Not made yet"}
        <svg className={styles.madeCaret} viewBox="0 0 24 24" aria-hidden="true">
          <path d={LAPTOP_ICONS.chevron} />
        </svg>
      </button>
      {anchor ? (
        <RowEditBox
          edit={{ recipeId: detail.recipe.id, column: "made", anchor, bare: true }}
          onClose={close}
        />
      ) : null}
    </div>
  );
}

/** For people who cook from this page rather than cook mode (U71). */
function RecipeKeepScreenOn() {
  const screen = useKeepScreenOn("recipe");
  return (
    <>
      <KeepScreenOn screen={screen} />
      <KeepScreenOnWhy screen={screen} />
    </>
  );
}

interface Props {
  detail: RecipeDetail;
  name: (userId: string) => string;
  shared: boolean;
}

function Ingredients({
  recipe,
  scaling,
  linked,
  adjustable = false,
}: {
  recipe: Recipe;
  scaling: Scaling;
  linked: RecipeDetail["linked"];
  /** With "Serves − 4 +" and "Adjust" working (not in Trash). */
  adjustable?: boolean;
}) {
  useScaleProblems(scaling);
  // A run-together line just split (2026-12-18): Undo under its first part until the page is left.
  const [splitUndo, setSplitUndo] = useState<{
    lineId: string;
    before: readonly IngredientLine[];
  } | null>(null);
  return (
    <section className={styles.panel} aria-labelledby="ingredients-title">
      <h2 id="ingredients-title">Ingredients</h2>
      <ServingsBar recipe={recipe} scaling={scaling} adjustable={adjustable} />
      {recipe.ingredients.length === 0 ? <p className={styles.hint}>None written yet.</p> : null}
      {sections(recipe.ingredients).map((group) => (
        <div key={group.key} className={styles.group}>
          {group.heading ? <h3 className={styles.subheading}>{group.heading}</h3> : null}
          {group.items.length > 0 ? (
            <ul className={styles.ingredients}>
              {group.items.map((line) => (
                <li key={line.id} data-gap={line.gapBefore ? "" : undefined}>
                  <ScaledLine
                    text={line.text}
                    line={showIngredient(line.text, scaling, scaling.held.has(line.id))}
                    scaling={scaling}
                    lineId={line.id}
                    canHold
                    links={line.links}
                    renderLink={(target, words) => (
                      <LinkedWords recipeId={target} linked={linked}>
                        {words}
                      </LinkedWords>
                    )}
                  />
                  {lineLinkIds(line).map((target) => (
                    <SubRecipe
                      key={target}
                      targetId={target}
                      path={[recipe.id]}
                      linked={linked}
                      units={scaling.units}
                      parentScaled={scaling.factor !== 1}
                    />
                  ))}
                  {adjustable ? (
                    <RunTogetherNote
                      recipeId={recipe.id}
                      lines={recipe.ingredients}
                      line={line}
                      onSplit={(before) => setSplitUndo({ lineId: line.id, before })}
                    />
                  ) : null}
                  {splitUndo?.lineId === line.id ? (
                    <p className={styles.suggestion} role="status">
                      <span>
                        Split into separate lines.{" "}
                        <button
                          type="button"
                          className={styles.suggestionButton}
                          onClick={() => {
                            void saveChange({
                              kind: "recipe",
                              id: recipe.id,
                              fields: { ingredients: [...splitUndo.before] },
                              changedAt: Date.now(),
                            });
                            setSplitUndo(null);
                          }}
                        >
                          Undo
                        </button>
                      </span>
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
    </section>
  );
}

/**
 * The directions. `timers`: times in its steps start a timer (U11, owner's request 2026-10-29); not
 * for a recipe in Trash.
 */
function Method({
  recipe,
  scaling,
  linked,
  timers = false,
}: {
  recipe: Recipe;
  scaling: Scaling;
  linked: RecipeDetail["linked"];
  timers?: boolean;
}) {
  const groups = sections(recipe.directions);
  const listIds = useId();
  // On a laptop the hint says "Click" (U23, owner's choice 2026-11-06); elsewhere "Tap".
  const pointer = usePointer();
  // Opened at a step (a timer's notification): that step in view, and marked for a moment.
  useEffect(() => {
    if (/^#step-\d+$/.test(window.location.hash)) markStep(window.location.hash.slice(1));
  }, []);
  // The ingredients each step uses (U16), worked out again only when the recipe changes.
  const { ingredients, directions } = recipe;
  const uses = useMemo(
    () => usesByStep(ingredients, directions, linked),
    [ingredients, directions, linked],
  );
  const anyUses = directions.some((s) => !s.heading && (uses.get(s.id)?.length ?? 0) > 0);
  // Off, under each step, or in its text (U70): the account's choice, for every recipe.
  const [mode, setMode] = useStepIngredients();
  const { factor, units, held } = scaling;
  const texts = useMemo(
    () =>
      mode === "text" ? stepTexts(uses, ingredients, directions, { factor, units, held }) : null,
    [mode, uses, ingredients, directions, factor, units, held],
  );
  // All closed when the recipe opens (owner's choice 2026-11-04), and not remembered.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  // Fennl's bake-time suggestion for another pan (phase F2), under the step that gives the time.
  const note = scaling.pans ? bakeNote(recipe, scaling.pans, scaling.factor) : null;
  // Numbering carries on across sections; headings and lines that are only a link have none.
  const numbers = useMemo(() => stepNumbersOf(directions), [directions]);
  return (
    <section className={styles.method} aria-labelledby="method-title">
      <div className={styles.methodHead}>
        <h2 id="method-title">Directions</h2>
        {anyUses && timers ? <StepIngredientsSwitch choice={mode} onChoose={setMode} /> : null}
      </div>
      {anyUses && mode === "off" ? (
        <p className={styles.stepHint}>
          {pointer ? "Click" : "Tap"} a step’s number to see the ingredients it uses.
        </p>
      ) : null}
      {recipe.directions.length === 0 ? <p className={styles.hint}>None written yet.</p> : null}
      {groups.map((group) => (
        <div key={group.key} className={styles.group}>
          {group.heading ? <h3 className={styles.subheading}>{group.heading}</h3> : null}
          {group.items.length > 0 ? (
            <ol className={styles.steps}>
              {group.items.map((step) => {
                // A line that's only a link has no number (U49, owner's request 2026-12-07).
                const number = numbers.get(step.id) ?? null;
                const used = uses.get(step.id) ?? [];
                const listId = `${listIds}-uses-${step.id}`;
                const isOpen = mode === "under" || (mode === "off" && open.has(step.id));
                const inText = texts?.get(step.id);
                const show = (from: number, to: number) =>
                  showStepText(step.text, from, to, inText?.added ?? [], scaling);
                return (
                  <li
                    key={step.id}
                    id={number === null ? undefined : `step-${number}`}
                    data-gap={step.gapBefore ? "" : undefined}
                  >
                    {number === null ? (
                      <span aria-hidden="true" />
                    ) : (
                      <StepNumber
                        number={number}
                        listId={mode === "off" && used.length > 0 ? listId : undefined}
                        open={isOpen}
                        onToggle={() => setOpen((now) => toggled(now, step.id))}
                      />
                    )}
                    <div className={styles.stepBody}>
                      <ScaledLine
                        text={step.text}
                        line={show(0, step.text.length)}
                        scaling={scaling}
                        lineId={step.id}
                        canHold={false}
                        parts={
                          timers ? stepParts(step.text, (_, from, to) => show(from, to)) : null
                        }
                        renderTime={(time) => (
                          <TimeLink
                            time={time}
                            stepText={step.text}
                            number={number ?? 0}
                            recipeTitle={recipe.title}
                          />
                        )}
                        links={step.links}
                        renderLink={(target, words) => (
                          <LinkedWords recipeId={target} linked={linked}>
                            {words}
                          </LinkedWords>
                        )}
                        renderMissing={(ids) => <MissingWordLinks ids={ids} linked={linked} />}
                      />
                      {step.linkedRecipeId ? (
                        <StepLink targetId={step.linkedRecipeId} linked={linked} />
                      ) : null}
                      <BrokenWordLinks text={step.text} links={step.links} linked={linked} />
                      {inText ? <StepAlso also={inText.also} /> : null}
                      {used.length > 0 && !inText ? (
                        <StepUsesList
                          id={listId}
                          open={isOpen}
                          uses={used.map(({ use }) => use)}
                          step={step}
                          lines={ingredients}
                          steps={directions}
                          scaling={scaling}
                          stepAnchor={(n) => `step-${n}`}
                        />
                      ) : null}
                      {note?.stepId === step.id ? <Suggestion text={note.text} /> : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : null}
        </div>
      ))}
    </section>
  );
}

const RATINGS = [1, 2, 3, 4, 5];

function saveOpinion(recipeId: string, fields: OpinionChange["fields"]): Promise<boolean> {
  return save({ kind: "opinion", recipeId, fields, changedAt: Date.now() });
}

/**
 * A note added in Fennl (U7): added, its words or links changed (U28 part 2), or deleted (or put
 * back).
 */
function saveNote(
  recipeId: string,
  note: { id: string; text?: string; links?: NoteLink[] | null; deleted?: boolean },
): Promise<boolean> {
  return save({ kind: "note", recipeId, ...note, changedAt: Date.now() });
}

/**
 * The recipe's own note, which anyone in the household can change, with its links: only the part
 * that changed, so a change to the other made elsewhere is kept (last change wins, each its own).
 */
function saveRecipeNote(
  recipeId: string,
  fields: { notes?: string; noteLinks?: NoteLink[] | null },
): Promise<boolean> {
  return save({ kind: "recipe", id: recipeId, fields, changedAt: Date.now() });
}

/**
 * What's being written in the Notes section: a new note, a change to one, or the recipe's own;
 * its words and links now, and as they were.
 */
type Writing = ({ kind: "add" } | { kind: "note"; id: string } | { kind: "recipe" }) & {
  initial: string;
  initialLinks: NoteLink[] | null;
  text: string;
  links: NoteLink[] | null;
};

/**
 * Notes (U7, owner's choices 2026-10-27): one section. The recipe's own note first, labelled with
 * where the recipe came from, which anyone can edit; then the notes added in Fennl, oldest first,
 * each signed with its writer's name and day, which only its writer can change or delete. Notes
 * are written in a card that looks like the note will (mockup A), with its Cancel and Add note in
 * the signature line. Leaving the page with changed words asks whether to save them.
 */
function Notes({
  detail,
  name,
  shared,
  me,
  editable,
  readOnly = false,
}: Props & { me: string; editable: boolean; readOnly?: boolean }) {
  const { recipe } = detail;
  const notes = detail.notes.filter((n) => n.text.trim());
  const [writing, setWriting] = useState<Writing | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removed, setRemoved] = useState<string | null>(null);
  const [leavingTo, setLeavingTo] = useState<string | null>(null);
  const leave = useRef<HTMLDialogElement>(null);
  const changed =
    writing !== null &&
    noteChanged(writing.text, writing.initial, writing.links, writing.initialLinks);

  const commit = async (w: Writing): Promise<boolean> => {
    // One blank line between paragraphs, as saved (U28 part 2).
    const { text, links } = noteToSave(w.text, w.links);
    // Only what changed is sent: the words, the links, or both.
    const was = noteToSave(w.initial, w.initialLinks);
    const textChanged = text !== was.text;
    const linksChanged = JSON.stringify(links) !== JSON.stringify(was.links);
    let ok = true;
    if (textChanged || linksChanged) {
      setSaving(true);
      ok =
        w.kind === "recipe"
          ? await saveRecipeNote(recipe.id, {
              ...(textChanged ? { notes: text } : {}),
              ...(linksChanged ? { noteLinks: links } : {}),
            })
          : w.kind === "add"
            ? await saveNote(recipe.id, {
                id: crypto.randomUUID(),
                text,
                ...(links ? { links } : {}),
              })
            : text
              ? await saveNote(recipe.id, {
                  id: w.id,
                  ...(textChanged ? { text } : {}),
                  ...(linksChanged ? { links } : {}),
                })
              : await remove(w.id);
      setSaving(false);
    }
    setFailed(!ok);
    if (ok) setWriting(null);
    return ok;
  };

  const remove = async (id: string): Promise<boolean> => {
    const ok = await saveNote(recipe.id, { id, deleted: true });
    if (ok) setRemoved(id);
    return ok;
  };

  const undoRemove = async (id: string) => {
    const ok = await saveNote(recipe.id, { id, deleted: false });
    setFailed(!ok);
    if (ok) setRemoved(null);
  };

  // Ask before leaving with words not saved (owner's choice 2026-10-27); not when they're as they
  // were.
  useEffect(() => {
    if (!changed) return;
    return guardLeaving((to) => {
      setLeavingTo(to);
      leave.current?.showModal();
    });
  }, [changed]);

  const go = (to: string) => {
    leave.current?.close();
    setLeavingTo(null);
    navigate(to, { force: true });
  };

  if (readOnly && !recipe.notes.trim() && notes.length === 0) return null;
  const start = (w: Writing) => {
    setFailed(false);
    setRemoved(null);
    setWriting(w);
  };
  const box = (signature: ReactNode, label: string) =>
    writing ? (
      <NoteBox
        recipeId={recipe.id}
        writing={writing}
        label={label}
        signature={signature}
        hint={
          writing.kind === "recipe"
            ? "The recipe's own note, for everyone. Delete everything to remove it."
            : writing.kind === "note"
              ? "Delete everything to remove your note."
              : shared
                ? `Signed ${name(me)}, with today's date, and shown to your household.`
                : `Signed ${name(me)}, with today's date.`
        }
        editable={editable}
        saving={saving}
        onChange={(text, links) => setWriting((w) => (w ? { ...w, text, links } : w))}
        onSave={() => void commit(writing)}
        onCancel={() => setWriting(null)}
        onDelete={writing.kind === "note" ? () => void commit({ ...writing, text: "" }) : null}
      />
    ) : null;
  const signedBy = (userId: string, date: string) => (
    <span className={styles.noteBy}>
      <span className={styles.signature}>{name(userId)}</span>
      <span>{date}</span>
    </span>
  );

  return (
    <section className={styles.section} aria-labelledby="notes-title">
      <h2 id="notes-title">Notes</h2>
      {recipe.notes.trim() || notes.length > 0 ? (
        <ul className={styles.noteList}>
          {recipe.notes.trim() || writing?.kind === "recipe" ? (
            <li className={styles.noteEntry}>
              {writing?.kind === "recipe" ? (
                box(
                  <span className={styles.noteSource}>{noteFrom(recipe.source)}</span>,
                  "The recipe's note",
                )
              ) : (
                <>
                  <NoteText text={recipe.notes} links={recipe.noteLinks} linked={detail.linked} />
                  <p className={styles.noteLine}>
                    <span className={styles.noteSource}>{noteFrom(recipe.source)}</span>
                    {readOnly ? null : (
                      <button
                        type="button"
                        className={`${styles.textButton} ${styles.noteEdit}`}
                        disabled={!editable || writing !== null}
                        onClick={() =>
                          start({
                            kind: "recipe",
                            initial: recipe.notes,
                            text: recipe.notes,
                            initialLinks: recipe.noteLinks ?? null,
                            links: recipe.noteLinks ?? null,
                          })
                        }
                      >
                        <LaptopIcon path={PEN} />
                        Edit<span className="visually-hidden"> the recipe&rsquo;s note</span>
                      </button>
                    )}
                  </p>
                </>
              )}
            </li>
          ) : null}
          {notes.map((note) => (
            <li key={note.id} className={styles.noteEntry}>
              {writing?.kind === "note" && writing.id === note.id ? (
                box(signedBy(note.userId, noteDate(note)), "Your note")
              ) : (
                <>
                  <NoteText text={note.text} links={note.links} linked={detail.linked} />
                  <p className={styles.noteLine}>
                    {signedBy(note.userId, noteDate(note))}
                    {!readOnly && note.userId === me ? (
                      <button
                        type="button"
                        className={`${styles.textButton} ${styles.noteEdit}`}
                        disabled={!editable || writing !== null}
                        onClick={() =>
                          start({
                            kind: "note",
                            id: note.id,
                            initial: note.text,
                            text: note.text,
                            initialLinks: note.links ?? null,
                            links: note.links ?? null,
                          })
                        }
                      >
                        <LaptopIcon path={PEN} />
                        Edit
                        <span className="visually-hidden">
                          {" "}
                          your note from {noteDay(new Date(note.writtenAt))}
                        </span>
                      </button>
                    ) : null}
                  </p>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {readOnly ? null : writing?.kind === "add" ? (
        box(signedBy(me, noteDay(new Date())), "Your note")
      ) : (
        <button
          type="button"
          className={styles.moreButton}
          disabled={!editable || writing !== null}
          onClick={() =>
            start({ kind: "add", initial: "", text: "", initialLinks: null, links: null })
          }
        >
          <span aria-hidden="true" className={styles.plus}>
            +
          </span>
          <LaptopIcon path={PLUS} />
          Add a note
        </button>
      )}
      <p role="status" className={styles.hint}>
        {removed ? (
          <>
            Note deleted.{" "}
            <button
              type="button"
              className={styles.textButton}
              disabled={!editable}
              onClick={() => void undoRemove(removed)}
            >
              Undo
            </button>
          </>
        ) : null}
      </p>
      {failed ? (
        <p role="alert" className={styles.error}>
          Couldn&rsquo;t save the note just now. Please try again.
        </p>
      ) : null}
      <dialog
        ref={leave}
        className={styles.adjust}
        aria-labelledby="leave-note-title"
        onClose={() => setLeavingTo(null)}
      >
        <h2 id="leave-note-title" className={styles.adjustTitle}>
          Save the note before leaving?
        </h2>
        <p>What you&rsquo;ve written hasn&rsquo;t been saved yet.</p>
        <div className={styles.leaveButtons}>
          <button
            type="button"
            className={styles.primary}
            disabled={saving}
            onClick={() =>
              void (async () => {
                const to = leavingTo;
                if (writing && (await commit(writing)) && to) go(to);
                else leave.current?.close();
              })()
            }
          >
            Save note
          </button>
          <button
            type="button"
            className={styles.secondary}
            disabled={saving}
            onClick={() => leavingTo && go(leavingTo)}
          >
            Don&rsquo;t save
          </button>
          <button
            type="button"
            className={styles.textButton}
            onClick={() => leave.current?.close()}
          >
            Keep writing
          </button>
        </div>
      </dialog>
    </section>
  );
}

/**
 * The card a note is written in (mockup A): the words, then its signature line with a quiet
 * Cancel and a small "Add note" (or "Done") beside it. Escape cancels; Ctrl or ⌘ with Enter adds
 * it. Clicking away from it while nothing has changed closes it. Since U28 part 2 the words are
 * the editor's Notes box (loaded when the card first opens): a line ending in ":" is a bold
 * heading, Heading and Link a recipe work on the cursor's line, and a line can link to a recipe,
 * with the link mark's menu and finder. Undo and Redo work in the box (Ctrl+Z and Ctrl+Shift+Z).
 */
function NoteBox({
  recipeId,
  writing,
  label,
  signature,
  hint,
  editable,
  saving,
  onChange,
  onSave,
  onCancel,
  onDelete,
}: {
  recipeId: string;
  writing: Writing;
  label: string;
  signature: ReactNode;
  hint: string;
  editable: boolean;
  saving: boolean;
  onChange: (text: string, links: NoteLink[] | null) => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: (() => void) | null;
}) {
  const hintId = useId();
  const changed = noteChanged(writing.text, writing.initial, writing.links, writing.initialLinks);
  // A new note needs words; a change can empty it (which removes it).
  const canSave = editable && !saving && (writing.kind !== "add" || writing.text.trim() !== "");
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!changed) return onCancel();
    if (canSave) onSave();
  };
  // The words and links as typed, with Undo and Redo, handed up as they change.
  const [history] = useState(() => new TextHistory({ text: writing.text, links: writing.links }));
  const typed = useSyncExternalStore(history.subscribe, history.getSnapshot);
  const changedUp = useEffectEvent(() => onChange(typed.text, typed.links));
  useEffect(() => changedUp(), [typed.text, typed.links]);
  useEffect(() => () => history.dispose(), [history]);
  const targets = useLinkTargets(recipeId);
  // The whole card in view as it opens, Cancel and Add note included (the words take the focus
  // as soon as their box has loaded: autoFocus below).
  // On a phone the card is kept above the tab bar and the keypad, which covers the screen without
  // the page knowing (an iPhone's doesn't shrink the window; owner's report 2026-12-12: the card
  // "extends below the visible area"), as the keypad opens and as the card grows.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const card = form.current;
    if (!card) return;
    const fit = () => keepAboveBottom(card);
    fit();
    const screen = window.visualViewport;
    screen?.addEventListener("resize", fit);
    const growing = new ResizeObserver(fit);
    growing.observe(card);
    return () => {
      screen?.removeEventListener("resize", fit);
      growing.disconnect();
      document.documentElement.style.removeProperty("--keypad-room");
    };
  }, []);
  // Clicking or tapping away while nothing has changed closes it.
  const away = useEffectEvent(() => {
    if (!changed && !saving) onCancel();
  });
  useEffect(() => {
    const down = (event: PointerEvent) => {
      if (!form.current?.contains(event.target as Node)) away();
    };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, []);
  const links = useMemo(() => noteLinkRows(typed.text, typed.links), [typed.text, typed.links]);
  const wordLinks = useMemo(
    () => noteWordLinkSpans(typed.text, typed.links),
    [typed.text, typed.links],
  );
  return (
    <form
      ref={form}
      className={styles.composer}
      onSubmit={submit}
      onBlur={(event) => {
        // Tabbing away (a click away is noticed above, as Safari doesn't focus buttons).
        const to = event.relatedTarget as Node | null;
        if (to && !event.currentTarget.contains(to) && !changed && !saving) onCancel();
      }}
    >
      <LazyListEditor
        kind="notes"
        bare
        autoFocus
        label={label}
        describedBy={hintId}
        placeholder="Write a note…"
        maxLength={RECIPE_RULES.notesLength}
        value={typed.text}
        editable={editable && !saving}
        onChange={(text, apart, spans) => history.setText(text, apart, spans)}
        onUndo={() => history.undo()}
        onRedo={() => history.redo()}
        links={links}
        wordLinks={wordLinks}
        onWordLinks={(spans) => history.setWordLinks(spans)}
        recipes={targets.recipes}
        canLinkTo={targets.canLinkTo}
        onLink={(line, linked) => history.setLink(line, linked)}
        // Through the page's own check: a changed note asks before leaving.
        onOpenLink={(linked) => navigate(`/recipes/${linked}`)}
        onEscape={onCancel}
        onSubmit={() => form.current?.requestSubmit()}
      />
      <span id={hintId} className="visually-hidden">
        {hint}
      </span>
      <div className={styles.composerLine}>
        {signature}
        <span className={styles.composerButtons}>
          {onDelete ? (
            <button
              type="button"
              className={`${styles.quietButton} ${styles.quietDanger}`}
              disabled={!editable || saving}
              onClick={onDelete}
            >
              Delete
            </button>
          ) : null}
          <button type="button" className={styles.quietButton} disabled={saving} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className={styles.pill} disabled={!canSave}>
            {saving ? "Saving…" : writing.kind === "add" ? "Add note" : "Save"}
          </button>
        </span>
      </div>
    </form>
  );
}

/**
 * Scrolls the page so `card` ends above what covers the bottom of the screen (a phone's keypad,
 * its tab bar), its top kept in view when it doesn't all fit.
 */
function keepAboveBottom(card: HTMLElement): void {
  const screen = window.visualViewport;
  let top = screen ? screen.offsetTop : 0;
  let bottom = screen ? screen.offsetTop + screen.height : window.innerHeight;
  // A phone's top bar stays over the page's top.
  const head = document.querySelector("header");
  if (head) {
    const bar = head.getBoundingClientRect();
    if (bar.height > 0 && bar.top <= top + 1 && bar.bottom > top) top = bar.bottom;
  }
  // The keypad's height, as room for the page to scroll the card above it (the app's frame adds
  // it under the page while it's set), and the phone's tab bar when it shows over the page.
  const keypad = screen ? Math.max(0, window.innerHeight - bottom) : 0;
  document.documentElement.style.setProperty("--keypad-room", `${Math.round(keypad)}px`);
  for (const tabs of document.querySelectorAll('nav[aria-label="Main"]')) {
    const bar = tabs.getBoundingClientRect();
    if (bar.height > 0 && bar.top < bottom && bar.bottom >= bottom - 1) bottom = bar.top;
  }
  const box = card.getBoundingClientRect();
  const gap = 12;
  const below = box.bottom + gap - bottom;
  if (below <= 0) return;
  // Never past the card's own top: a tall card shows from its start.
  const room = box.top - top - gap;
  const by = Math.min(below, Math.max(0, room));
  if (by > 0) window.scrollBy({ top: by });
}

function Nutrition({ recipe }: { recipe: Recipe }) {
  const [hidden] = useHideNutrition();
  const nutrition = recipe.nutrition;
  // Hidden in Settings (phase F4): kept, just out of sight.
  if (!nutrition || hidden) return null;
  const values = (Object.keys(NUTRIENTS) as Nutrient[]).filter(
    (key) => nutrition.perServing[key] !== undefined,
  );
  if (values.length === 0 && !nutrition.text) return null;
  return (
    <section className={styles.section} aria-labelledby="nutrition-title">
      <h2 id="nutrition-title">Nutrition per serving</h2>
      {values.length > 0 ? (
        <dl className={styles.nutrition}>
          {values.map((key) => (
            <div key={key}>
              <dt>{NUTRIENT_NAMES[key]}</dt>
              <dd>
                {nutrition.perServing[key]} {NUTRIENTS[key]}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {nutrition.text ? <p className={styles.notes}>{nutrition.text}</p> : null}
      <p className={styles.hint}>{NUTRITION_FROM[nutrition.source]}</p>
    </section>
  );
}

/**
 * A recipe in Trash (phase C9): what happens to it, putting it back, and the recipe itself to
 * read (phase C11: it may have to wait there for room under the plan's limit). Nothing here
 * changes it until it's back.
 */
function InTrash({ detail, editable }: { detail: RecipeDetail; editable: boolean }) {
  const [failed, setFailed] = useState(false);
  const { recipe, members } = detail;
  const names = new Map(members.map((m: Member) => [m.userId, firstName(m.name)]));
  const name = (userId: string) => names.get(userId) ?? "Someone";
  // Putting it back needs room under the plan's recipe limit (phase C11).
  const usage = useUsage();
  const blocked = useAddBlocked(true);
  const [noRoom, setNoRoom] = useState(false);
  const restore = async () => {
    if (blocked) reportRefused(blocked, "restore");
    return blocked
      ? setNoRoom(true)
      : setFailed(
          !(await save({
            kind: "recipe",
            id: recipe.id,
            fields: {},
            deleted: false,
            changedAt: Date.now(),
          })),
        );
  };
  return (
    <article className={styles.recipePage}>
      <Link href="/trash" className={styles.back}>
        ← Trash
      </Link>
      {recipe.source.kind === "person" && recipe.source.name ? (
        <p className={styles.byPerson}>{recipe.source.name}</p>
      ) : null}
      <h1 tabIndex={-1} className={styles.recipeTitle}>
        {recipe.title || "Untitled"}
      </h1>
      <p>This recipe is in Trash. {trashText(recipe.deletedAt ?? "")}, unless you put it back.</p>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.primary}
          disabled={!editable}
          onClick={() => void restore()}
        >
          <LaptopIcon path={UNDO} />
          Put back
        </button>
      </div>
      {failed ? (
        <p role="alert" className={styles.error}>
          Couldn&rsquo;t put it back just now. Please try again.
        </p>
      ) : null}
      <p role="status">
        {noRoom && blocked && usage ? `${restoreBlockedText(usage)} ${RECIPES_STAY}` : ""}
      </p>

      {recipe.description.trim() ? <p className={styles.headnote}>{recipe.description}</p> : null}
      <Facts recipe={recipe} scaling={AS_WRITTEN} />
      {detail.categories.length > 0 ? (
        <ul className={styles.chips} aria-label="Categories">
          {detail.categories.map((path) => (
            <li key={path}>{path}</li>
          ))}
        </ul>
      ) : null}
      <div className={styles.columns}>
        <Ingredients recipe={recipe} scaling={AS_WRITTEN} linked={detail.linked} />
        <Method recipe={recipe} scaling={AS_WRITTEN} linked={detail.linked} />
      </div>
      {/* Everyone's notes, to read: nothing changes in Trash. */}
      <Notes
        detail={detail}
        name={name}
        shared={members.length > 1}
        me=""
        editable={false}
        readOnly
      />
      <Nutrition recipe={recipe} />
      <div className={styles.section}>
        <Originals
          photos={detail.photos.filter((p) => p.role === "import_original")}
          title={recipe.title}
        />
        <p className={styles.hint}>
          <SourceLink recipe={recipe} />
        </p>
      </div>
    </article>
  );
}

export function RecipePage({ id }: { id: string }) {
  const detail = useRecipe(id);
  // The person's draft of it (U27 part 3): a strip at the top, or, for a new recipe not yet in
  // the recipe box, its editor.
  const drafts = useDrafts();
  const draft = drafts?.find((item) => item.recipeId === id);
  const newDraft = detail === null && draft?.isNew === true;
  useEffect(() => {
    if (newDraft) navigate(`/recipes/${id}/edit`, { replace: true });
  }, [newDraft, id]);
  const status = useSyncStatus();
  const editable = canEdit(status);
  const wide = useWide();
  const heading = useRef<HTMLHeadingElement>(null);
  // Discarded from the strip (U27 part 3): said once, and the focus goes to the title.
  const [discarded, setDiscarded] = useState(false);
  const title = detail?.recipe.title;
  const scaling = useScaling(detail?.recipe ?? null);
  // Version history (G2): the panel, the version shown in place of the recipe, and Undo for a
  // restore made just now.
  const [historyOpen, setHistoryOpen] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [undoRestore, setUndoRestore] = useState<(() => void) | null>(null);
  const { tree } = useLibrary();
  const history = useHistory(id, detail?.recipe.updatedAt ?? "", historyOpen || viewing !== null);

  useEffect(() => {
    if (!title) return;
    document.title = `${title} · Fennl`;
    // The page arrives after the switch to it: start keyboard and screen-reader users at the
    // recipe's title (unless they've already moved on).
    const active = document.activeElement;
    if (!active || active === document.body || active.id === "main") heading.current?.focus();
  }, [title]);

  if (detail === undefined || (detail === null && (drafts === null || newDraft))) {
    return (
      <p role="status" className="visually-hidden">
        Opening the recipe…
      </p>
    );
  }
  if (detail === null || detail.recipe.expungedAt) {
    return (
      <>
        <Link href="/" className={styles.back}>
          ← All recipes
        </Link>
        <h1 tabIndex={-1} className={styles.recipeTitle}>
          This recipe isn&rsquo;t here
        </h1>
        <p>
          {detail
            ? "It was deleted for good after its time in Trash."
            : "It may have been deleted, or it hasn’t reached this device yet."}
        </p>
      </>
    );
  }
  if (detail.recipe.deletedAt) {
    return <InTrash detail={detail} editable={editable} />;
  }

  const { recipe, members } = detail;
  const names = new Map(members.map((m: Member) => [m.userId, firstName(m.name)]));
  const name = (userId: string) => names.get(userId) ?? "Someone";
  const shared = members.length > 1;
  const me = members[0]?.userId ?? "";

  const trash = async () => {
    const changedAt = Date.now();
    if (await save({ kind: "recipe", id, fields: {}, deleted: true, changedAt })) {
      // The list says so, with Undo (phase C9).
      noteTrashed(id, recipe.title, changedAt);
      navigate("/");
    }
  };

  const gallery = detail.photos.filter((p) => p.role === "photo");
  const cover = gallery[0] ?? null;
  const { rows: historyRows, nowText } = historyView(detail, history, tree);
  const viewingRow = historyRows.find((row) => row.version.id === viewing) ?? null;
  const toggleHistory = () => {
    setHistoryOpen((open) => !open);
    setViewing(null);
  };
  const strip =
    draft && !draft.isNew ? (
      <DraftStrip
        recipeId={id}
        editable={editable}
        onDiscarded={() => {
          setDiscarded(true);
          heading.current?.focus();
        }}
      />
    ) : queryParam("saved") !== null ? (
      // Just saved by Fennl's button in the browser (U55 part 2).
      <SavedStrip
        recipeId={id}
        site={siteOf(detail.recipe.source.url ?? detail.recipe.import?.externalId)}
        editable={editable}
      />
    ) : null;

  return (
    <article
      className={`${cover && !viewingRow ? styles.recipeWithPhoto : styles.recipe} ${styles.recipePage}`}
      data-history-open={historyOpen && wide ? "" : undefined}
    >
      {cover ? <Painting hash={cover.imageHash} /> : null}
      <div className={styles.recipeTop}>
        <Link href="/" className={styles.back}>
          ← All recipes
        </Link>
        <div className={styles.topActions}>
          <Link href={`/recipes/${id}/edit`} className={styles.topAction}>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 20h4L19 9l-4-4L4 16z" />
            </svg>
            <span className={styles.topLabel}>
              Edit<span className="visually-hidden"> recipe</span>
            </span>
          </Link>
          <Link href={`/recipes/${id}/print`} className={styles.topAction}>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2" />
              <path d="M7 14h10v6H7z" />
            </svg>
            <span className={styles.topLabel}>Print</span>
          </Link>
          <button
            type="button"
            className={styles.topAction}
            aria-pressed={historyOpen}
            data-on={historyOpen ? "" : undefined}
            onClick={toggleHistory}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
              <path d="M12 7v5l3 2" />
            </svg>
            <span className={styles.topLabel}>History</span>
          </button>
          <button
            type="button"
            className={styles.topAction}
            onClick={() => void trash()}
            disabled={!editable}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-12M9 7V4h6v3" />
            </svg>
            <span className={styles.topLabel}>
              <span className="visually-hidden">Move to </span>Trash
            </span>
          </button>
        </div>
      </div>
      {viewingRow ? (
        <VersionView
          detail={detail}
          row={viewingRow}
          rows={historyRows}
          tree={tree}
          editable={editable}
          onView={setViewing}
          onRestored={(undo) => {
            setViewing(null);
            setUndoRestore(() => () => {
              undo();
              setUndoRestore(null);
            });
          }}
        />
      ) : (
        <>
          {strip && (wide || !cover) ? strip : null}
          <p role="status" className="visually-hidden">
            {discarded && !draft ? "Changes discarded." : ""}
          </p>
          <div className={cover ? styles.hero : undefined}>
            {cover ? (
              <div className={styles.heroPhoto}>
                <Gallery
                  photos={gallery}
                  title={recipe.title}
                  addedBy={(photo) =>
                    shared && photo.addedByUserId !== me ? name(photo.addedByUserId) : null
                  }
                />
              </div>
            ) : null}
            <header className={styles.recipeHeader}>
              {/* A phone with a cover shows it from the screen's top edge: the strip starts the
                words over its faded foot. */}
              {strip && !wide && cover ? strip : null}
              <div className={styles.categoryLine}>
                {detail.categories.length > 0 ? (
                  <ul className={styles.eyebrow} aria-label="Categories">
                    {detail.categories.map((path) => (
                      <li key={path}>
                        <CategoryPath path={path} />
                      </li>
                    ))}
                  </ul>
                ) : null}
                {/* After the categories (owner's choice 2026-12-05); on a computer its panel opens
                  under the line's start, so it stays put as ticked categories grow the line. */}
                <ChangeCategories
                  recipeId={id}
                  any={detail.categories.length > 0}
                  disabled={!editable}
                />
              </div>
              <h1 ref={heading} tabIndex={-1} className={styles.recipeTitle}>
                {recipe.title}
              </h1>
              {recipe.source.kind === "person" && recipe.source.name ? (
                <p className={styles.byPerson}>{recipe.source.name}</p>
              ) : null}
              <Meta detail={detail} name={name} shared={shared} me={me} editable={editable} />
              {recipe.description.trim() ? <Headnote text={recipe.description} /> : null}
              <Facts recipe={recipe} scaling={scaling} />
              <div className={styles.actions}>
                {recipe.directions.some((step) => !step.heading) ? (
                  <Link href={`/recipes/${id}/cook`} className={styles.startCooking}>
                    <LaptopIcon path={PLAY} fill />
                    Start cooking
                  </Link>
                ) : null}
                <MadeIt detail={detail} name={name} shared={shared} editable={editable} />
                <RecipeKeepScreenOn />
              </div>
              <PrintCopy id={id} />
            </header>
          </div>

          <EarlierVersion detail={detail} me={me} editable={editable} />

          <div className={styles.columns}>
            <Ingredients recipe={recipe} scaling={scaling} linked={detail.linked} adjustable />
            <Method recipe={recipe} scaling={scaling} linked={detail.linked} timers />
          </div>

          <Notes detail={detail} name={name} shared={shared} me={me} editable={editable} />
          <Nutrition recipe={recipe} />
          <div className={styles.section}>
            <Originals
              photos={detail.photos.filter((p) => p.role === "import_original")}
              title={recipe.title}
            />
          </div>
        </>
      )}
      {historyOpen ? (
        <HistoryPanel
          history={history}
          rows={historyRows}
          nowText={nowText}
          viewing={viewingRow ? viewingRow.version.id : null}
          undo={nowText ? undoRestore : null}
          onView={(versionId) => {
            setViewing(versionId);
            if (!wide) setHistoryOpen(false);
          }}
          onClose={() => {
            setHistoryOpen(false);
            setViewing(null);
          }}
        />
      ) : null}
    </article>
  );
}
