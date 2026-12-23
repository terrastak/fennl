import { countFeature } from "../usage/count";
import { useEffect, useId, useRef, useState } from "react";
import {
  COLUMN_NAMES,
  MAX_PRINT_RECIPES,
  PAGE_SIZES,
  PAPERS,
  PAPER_NAMES,
  PRINT_COLUMNS,
  SIZE_NAMES,
  paperOf,
  type PageSize,
  type PrintOptions,
} from "../../shared/print";
import { STEP_INGREDIENTS, STEP_INGREDIENTS_NAMES } from "../../shared/stepAmounts";
import { recipeLinkIds } from "../../shared/subRecipes";
import { LaptopIcon } from "../recipes/LaptopIcon";
import { LAPTOP_ICONS } from "../recipes/laptopIcons";
import { useHideNutrition } from "../recipes/nutritionSetting";
import { usePointer } from "../recipes/usePointer";
import { useStepIngredients } from "../recipes/stepIngredientsSetting";
import { useUnits } from "../recipes/units";
import { Link } from "../router";
import { usePrintSet } from "../sync/useSync";
import { pageRule, photosReady } from "./booklet";
import { usePrintOptions } from "./printOptions";
import { Printout } from "./Printout";
import styles from "./printPage.module.css";

// The print page (phase F6). Printing one recipe should take two taps: Print on the recipe, then
// Print here, which is ready to press with the last choices used. The choices sit in a fold-out
// beside the preview for anyone who wants to change them, and are kept with the account.
//
// On a laptop (U23, owner's choices 2026-11-07): the choices always showing, in a column on the
// left with Print at its top (the one ink button), the layouts a short list with a check mark
// beside the chosen one; the pages previewed beside it at about 70% of their size, each as a
// sheet of paper. Only the screen changes: the printout itself is the same. Phones keep the
// fold-out above full-size pages.
//
// The layout as three choices (owner's choices 2026-12-22): the paper, then for a full page its
// text size (Small, Standard, Large, or Fit to page) and its columns. "Ingredients in steps" (U70,
// owner's choices 2026-12-23) starts as the person reads recipes on screen.

const SWITCH_NAMES: {
  key: Exclude<keyof PrintOptions, "layout" | "columns" | "steps">;
  label: string;
}[] = [
  { key: "photo", label: "Cover photo" },
  { key: "notes", label: "Notes" },
  { key: "household", label: "Everyone's stars" },
  { key: "nutrition", label: "Nutrition" },
  { key: "qr", label: "QR code to open it in Fennl" },
  { key: "linked", label: "Linked recipes, each on its own page" },
  { key: "contents", label: "Contents page" },
];

export function PrintPage({ ids, back }: { ids: string[]; back: string }) {
  const id = useId();
  const laptop = usePointer();
  const [options, choose] = usePrintOptions();
  const [units] = useUnits();
  const [onScreen] = useStepIngredients();
  const [hideNutrition] = useHideNutrition();
  const set = usePrintSet(ids.slice(0, MAX_PRINT_RECIPES), options.linked, options.notes);
  const [saveFailed, setSaveFailed] = useState(false);
  // How the steps show their ingredients (U70): as on screen until chosen here.
  const steps = options.steps ?? onScreen;
  // Fit to page: the recipes that need more than one page even with the smallest text.
  const [tooLong, setTooLong] = useState<string[]>([]);
  const paperChoice = paperOf(options.layout);
  // The full page's size to go back to from a recipe card.
  const [lastSize, setLastSize] = useState<PageSize>("standard");
  const [preparing, setPreparing] = useState(false);
  const paper = useRef<HTMLDivElement>(null);
  const printButton = useRef<HTMLButtonElement>(null);
  const one = ids.length === 1;
  const first = set?.recipes[0]?.recipe;
  const chosen = set?.recipes.filter((r) => !r.linkedFrom).length ?? 0;
  const linked = (set?.recipes.length ?? 0) - chosen;
  const hasLinks =
    set?.recipes.some(
      (r) =>
        (options.notes
          ? recipeLinkIds(r.recipe, r.notes)
          : recipeLinkIds({ ...r.recipe, noteLinks: null })
        ).length > 0,
    ) ?? false;

  // The title names the PDF a browser saves: the recipe's own name for one recipe.
  useEffect(() => {
    if (!set) return;
    document.title = one && first ? first.title || "Recipe" : "Recipes";
  }, [set, one, first]);

  // Print is ready to press as soon as there's something to print: printing a recipe is two
  // taps (owner's choice 2026-10-23).
  const ready = set !== undefined && set.recipes.length > 0;
  useEffect(() => {
    if (ready) printButton.current?.focus();
  }, [ready]);

  const change = (next: PrintOptions) => {
    setSaveFailed(false);
    void choose(next).then((saved) => setSaveFailed(!saved));
  };

  const print = async () => {
    countFeature("print");
    setPreparing(true);
    await photosReady(paper.current);
    setPreparing(false);
    window.print();
  };

  const backLabel = back.startsWith("/recipes/") ? "Back to the recipe" : "Back to recipes";
  const summary = !set
    ? ""
    : one
      ? (first?.title ?? "")
      : `${chosen} ${chosen === 1 ? "recipe" : "recipes"}`;
  const plusLinked =
    linked > 0 ? ` and ${linked} linked ${linked === 1 ? "recipe" : "recipes"}` : "";

  // The choices: always showing on a laptop, in a fold-out elsewhere.
  const choices = (
    <>
      <fieldset className={styles.fieldset}>
        <legend>Layout</legend>
        {PAPERS.map((paper) => (
          <label key={paper} className={`${styles.choice} ${styles.layoutChoice}`}>
            <input
              type="radio"
              name={`${id}-paper`}
              checked={paperChoice === paper}
              onChange={() => {
                if (paperChoice === "page") setLastSize(options.layout as PageSize);
                change({ ...options, layout: paper === "page" ? lastSize : paper });
              }}
            />
            <LaptopIcon path={LAPTOP_ICONS.check} className={styles.layoutCheck} />
            {PAPER_NAMES[paper]}
          </label>
        ))}
        {paperChoice !== "page" ? (
          <p className={styles.hint}>
            Choose the card size as the paper in the print window if it isn&rsquo;t already.
          </p>
        ) : null}
      </fieldset>
      {paperChoice === "page" ? (
        <>
          <fieldset className={styles.fieldset}>
            <legend>Text size</legend>
            {PAGE_SIZES.map((size) => (
              <label key={size} className={`${styles.choice} ${styles.layoutChoice}`}>
                <input
                  type="radio"
                  name={`${id}-size`}
                  checked={options.layout === size}
                  onChange={() => change({ ...options, layout: size })}
                />
                <LaptopIcon path={LAPTOP_ICONS.check} className={styles.layoutCheck} />
                {SIZE_NAMES[size]}
              </label>
            ))}
            {options.layout === "fit" ? (
              <p className={styles.hint}>
                {tooLong.length === 0
                  ? set && set.recipes.length > 1
                    ? "Each recipe as large as fits on one page."
                    : "As large as fits on one page."
                  : set && set.recipes.length > 1
                    ? `${tooLong.length === 1 ? `${tooLong[0]} needs` : `${tooLong.length} recipes need`} more than one page, even with the smallest text.`
                    : "This recipe needs more than one page, even with the smallest text."}
              </p>
            ) : null}
          </fieldset>
          <fieldset className={styles.fieldset}>
            <legend>Columns</legend>
            {PRINT_COLUMNS.map((columns) => (
              <label key={columns} className={`${styles.choice} ${styles.layoutChoice}`}>
                <input
                  type="radio"
                  name={`${id}-columns`}
                  checked={options.columns === columns}
                  onChange={() => change({ ...options, columns })}
                />
                <LaptopIcon path={LAPTOP_ICONS.check} className={styles.layoutCheck} />
                {COLUMN_NAMES[columns]}
              </label>
            ))}
          </fieldset>
        </>
      ) : null}
      <fieldset className={styles.fieldset}>
        <legend>Ingredients in steps</legend>
        {STEP_INGREDIENTS.map((choice) => (
          <label key={choice} className={`${styles.choice} ${styles.layoutChoice}`}>
            <input
              type="radio"
              name={`${id}-steps`}
              checked={steps === choice}
              onChange={() => change({ ...options, steps: choice })}
            />
            <LaptopIcon path={LAPTOP_ICONS.check} className={styles.layoutCheck} />
            {choice === "under" ? "Under each step" : STEP_INGREDIENTS_NAMES[choice]}
          </label>
        ))}
      </fieldset>
      <fieldset className={styles.fieldset}>
        <legend>Include</legend>
        {SWITCH_NAMES.filter(
          ({ key }) =>
            (key !== "nutrition" || !hideNutrition) &&
            (key !== "linked" || hasLinks) &&
            (key !== "contents" || chosen > 1),
        ).map(({ key, label }) => (
          <label key={key} className={styles.choice}>
            <input
              type="checkbox"
              checked={options[key]}
              onChange={(e) => change({ ...options, [key]: e.target.checked })}
            />
            {label}
          </label>
        ))}
        {paperChoice !== "page" ? (
          <p className={styles.hint}>Recipe cards leave out the photo and the headnote.</p>
        ) : null}
      </fieldset>
      <p className={`${styles.hint} ${styles.kept}`} role="status">
        {saveFailed ? null : <LaptopIcon path={LAPTOP_ICONS.check} />}
        {saveFailed
          ? "Couldn’t save these choices to your account just now; they’re used here."
          : "Your choices are kept for next time, on every device."}
      </p>
    </>
  );

  return (
    <main id="main" className={styles.page}>
      <style>{pageRule(options.layout)}</style>
      <div className={styles.toolbar}>
        <Link href={back} className={styles.back}>
          ← {backLabel}
        </Link>
        <h1 className={styles.heading}>
          <span className={styles.headingPrint}>
            Print{summary ? <span className={styles.headingColon}>: </span> : null}
          </span>
          {summary ? <span className={styles.headingName}>{summary}</span> : null}
          {plusLinked ? <span className={styles.headingLinked}>{plusLinked}</span> : null}
        </h1>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            ref={printButton}
            disabled={!ready || preparing}
            onClick={() => void print()}
          >
            <LaptopIcon path={LAPTOP_ICONS.print} />
            Print
          </button>
          <p className={styles.hint} role="status">
            {preparing
              ? "Getting the photos ready…"
              : "To save a PDF, choose it as the printer in the print window."}
          </p>
        </div>
        {ids.length > MAX_PRINT_RECIPES ? (
          <p className={styles.note}>
            A printout holds up to {MAX_PRINT_RECIPES} recipes, so the first {MAX_PRINT_RECIPES} are
            here. Print the rest after these.
          </p>
        ) : null}

        {laptop ? (
          <div className={styles.choices}>{choices}</div>
        ) : (
          <details className={styles.choices}>
            <summary>Change what&rsquo;s printed</summary>
            {choices}
          </details>
        )}
      </div>

      <div ref={paper} className={styles.preview}>
        {laptop ? <p className={styles.previewLabel}>Preview</p> : null}
        {set === undefined ? (
          <p role="status" className="visually-hidden">
            Getting the printout ready…
          </p>
        ) : set.recipes.length === 0 ? (
          <p className={styles.note}>
            There&rsquo;s nothing to print: the recipes may be in Trash or not on this device yet.
          </p>
        ) : (
          <Printout
            set={set}
            options={options}
            steps={steps}
            units={units}
            hideNutrition={hideNutrition}
            photoSize={one ? "full" : "thumb"}
            onFitted={setTooLong}
          />
        )}
      </div>
    </main>
  );
}
