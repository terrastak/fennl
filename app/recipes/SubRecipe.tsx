import { Fragment, useId, useMemo, useState, type ReactNode } from "react";
import { showIngredient, type UnitSystem } from "../../shared/scale";
import type { StepTime } from "../../shared/cook";
import { stepParts } from "../timers/stepParts";
import { TimeLink } from "../timers/TimeLink";
import { linkView, type LinkedRecipe } from "../../shared/subRecipes";
import type { WordLink } from "../../shared/recipe";
import { stepNumbersOf } from "../../shared/stepNumbers";
import { lineLinkIds, placedWordLinks } from "../../shared/wordLinks";
import { Link } from "../router";
import { servingsText } from "./format";
import { LaptopIcon } from "./LaptopIcon";
import { LAPTOP_ICONS } from "./laptopIcons";
import { withWordLinks, type LinePart } from "./linkedWords";
import { ShownText } from "./ScaleControls";
import { StepAlso, StepNumber, StepUsesList } from "./StepIngredients";
import { useStepIngredients } from "./stepIngredientsSetting";
import { showStepText, stepTexts } from "./stepText";
import { toggled, usesByStep } from "./stepUses";
import styles from "./recipes.module.css";

// A linked sub-recipe on the recipe page (phase F3): "1 cup BBQ sauce" can show the BBQ sauce
// recipe in place, or open it. It's shown as written: scaling this recipe never silently scales
// the one it links to. A link that stopped working keeps its line and says why.

export function SubRecipe({
  targetId,
  path,
  linked,
  units,
  parentScaled,
}: {
  targetId: string;
  /** The recipes already open above this one, the page's own first. */
  path: readonly string[];
  linked: Readonly<Record<string, LinkedRecipe>>;
  units: UnitSystem;
  /**
   * Whether the page's own recipe is scaled, for one linked straight from it; left out for one
   * linked from a linked recipe, which never says it.
   */
  parentScaled?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const view = linkView(targetId, path, (rid) => linked[rid]);

  if (view.kind === "gone") {
    return (
      <p className={styles.brokenLink}>
        The linked recipe isn&rsquo;t here any more (deleted, or no longer shared). The line is kept
        as written.
      </p>
    );
  }
  const { recipe } = view;
  if (recipe.status === "trash") {
    return (
      <p className={styles.brokenLink}>
        The linked recipe, {recipe.title}, is in <Link href="/trash">Trash</Link>.
      </p>
    );
  }
  if (view.kind !== "recipe") {
    return (
      <p className={styles.subRecipeLink}>
        <Link href={`/recipes/${recipe.id}`}>Open {recipe.title}</Link>
        {view.kind === "loop" ? " (it's already shown above)" : ""}
      </p>
    );
  }

  const makes = recipe.servings ? servingsText(recipe.servings) : null;
  return (
    <div className={styles.subRecipeLink}>
      <button
        type="button"
        className={styles.textButton}
        aria-expanded={open}
        aria-controls={`${id}-recipe`}
        onClick={() => setOpen(!open)}
      >
        {open ? `Hide ${recipe.title}` : `Show ${recipe.title}`}
      </button>{" "}
      <Link href={`/recipes/${recipe.id}`}>Open it</Link>
      <section
        id={`${id}-recipe`}
        className={styles.subRecipe}
        aria-label={recipe.title}
        hidden={!open}
      >
        {open ? (
          <>
            <p className={styles.subRecipeNote}>
              {makes ? `Makes: ${makes}. ` : ""}
              {/* Its space is kept while the page's recipe isn't scaled, so scaling it doesn't add
                  a line and push what's below (U29, owner's rule 2026-11-30: pages don't jump). */}
              {parentScaled !== undefined ? (
                <span className={parentScaled ? undefined : styles.keptSpace}>
                  {"Shown as written: scaling this recipe doesn't change it."}
                </span>
              ) : null}
            </p>
            <ul className={styles.ingredients}>
              {recipe.ingredients.map((line) =>
                line.heading ? (
                  <li key={line.id} className={styles.subRecipeHeading}>
                    {line.text}
                  </li>
                ) : (
                  <li key={line.id} data-gap={line.gapBefore ? "" : undefined}>
                    <LinkedParts
                      text={line.text}
                      parts={[{ line: showIngredient(line.text, { factor: 1, units }) }]}
                      links={line.links}
                      linked={linked}
                      ingredient
                    />
                    {lineLinkIds(line).map((target) => (
                      <SubRecipe
                        key={target}
                        targetId={target}
                        path={[...path, recipe.id]}
                        linked={linked}
                        units={units}
                      />
                    ))}
                  </li>
                ),
              )}
            </ul>
            {recipe.directions.length > 0 ? (
              <SubRecipeSteps recipe={recipe} anchor={id} linked={linked} units={units} />
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}

/**
 * A step's linked recipe (U27, owner's choice 2026-11-21): its name as a small link after the
 * step's words, opening it (never shown in place). One that stopped working flags the step, whose
 * words are kept, as an ingredient's link does. Also a note's linked line (U28 part 2, `what`).
 */
export function StepLink({
  targetId,
  linked,
  what = "step",
}: {
  targetId: string;
  linked: Readonly<Record<string, LinkedRecipe>>;
  /** What the linked line is part of, for when the recipe is gone ("The note is kept…"). */
  what?: "step" | "note";
}) {
  const recipe = linked[targetId];
  if (!recipe || recipe.status === "gone") {
    return (
      <p className={styles.brokenLink}>
        The linked recipe isn&rsquo;t here any more (deleted, or no longer shared). The {what} is
        kept as written.
      </p>
    );
  }
  if (recipe.status === "trash") {
    return (
      <p className={styles.brokenLink}>
        The linked recipe, {recipe.title}, is in <Link href="/trash">Trash</Link>.
      </p>
    );
  }
  return (
    <>
      {" "}
      <Link href={`/recipes/${recipe.id}`} className={styles.stepLink}>
        <LaptopIcon path={LAPTOP_ICONS.book} className={styles.stepLinkIcon} />
        {recipe.title}
      </Link>
    </>
  );
}

/**
 * Linked words (U49, owner's choices 2026-12-07): a link that opens the recipe; plain words while
 * it's gone or in Trash (BrokenWordLinks says why under the line).
 */
export function LinkedWords({
  recipeId,
  linked,
  children,
}: {
  recipeId: string;
  linked: Readonly<Record<string, LinkedRecipe>>;
  children: ReactNode;
}) {
  const recipe = linked[recipeId];
  if (!recipe || recipe.status !== "ok") return <>{children}</>;
  return (
    <Link href={`/recipes/${recipe.id}`} className={styles.linkedWords}>
      {children}
    </Link>
  );
}

/**
 * Under a step or a note's line: why its linked words aren't a link (their recipe gone or in
 * Trash), once a recipe; the words are kept. An ingredient's linked recipe says it in place.
 */
export function BrokenWordLinks({
  text,
  links,
  linked,
  what = "step",
}: {
  text: string;
  links: readonly WordLink[] | null | undefined;
  linked: Readonly<Record<string, LinkedRecipe>>;
  what?: "step" | "note";
}) {
  const ids = [...new Set(placedWordLinks(text, links).map((p) => p.recipeId))];
  return (
    <>
      {ids
        .filter((id) => linked[id]?.status !== "ok")
        .map((id) => (
          <StepLink key={id} targetId={id} linked={linked} what={what} />
        ))}
    </>
  );
}

/** Links whose words aren't in what's shown (an amount Fennl changed): named after the line. */
export function MissingWordLinks({
  ids,
  linked,
}: {
  ids: readonly string[];
  linked: Readonly<Record<string, LinkedRecipe>>;
}) {
  return (
    <>
      {ids
        .filter((id) => linked[id]?.status === "ok")
        .map((id) => (
          <StepLink key={id} targetId={id} linked={linked} />
        ))}
    </>
  );
}

/**
 * A line shown as written, its linked words links (U49) and a step's times drawn by
 * `renderTime`; with BrokenWordLinks under it, except for an ingredient (`ingredient`), whose
 * linked recipe says it in place.
 */
export function LinkedParts({
  text,
  parts,
  links,
  linked,
  renderTime,
  ingredient = false,
  what = "step",
}: {
  text: string;
  parts: readonly LinePart[];
  links: readonly WordLink[] | null | undefined;
  linked: Readonly<Record<string, LinkedRecipe>>;
  renderTime?: (time: StepTime) => ReactNode;
  ingredient?: boolean;
  what?: "step" | "note";
}) {
  const shown = withWordLinks(text, parts, links);
  return (
    <>
      {shown.parts.map((part, k) =>
        "time" in part ? (
          <Fragment key={k}>{renderTime?.(part.time)}</Fragment>
        ) : part.recipeId ? (
          <LinkedWords key={k} recipeId={part.recipeId} linked={linked}>
            <ShownText line={part.line} />
          </LinkedWords>
        ) : (
          <ShownText key={k} line={part.line} />
        ),
      )}
      {ingredient ? null : (
        <>
          <MissingWordLinks ids={shown.missing} linked={linked} />
          <BrokenWordLinks text={text} links={links} linked={linked} what={what} />
        </>
      )}
    </>
  );
}

const AS_WRITTEN_HELD: ReadonlySet<string> = new Set();

/**
 * A linked recipe's steps, as written, each number opening the ingredients it uses (U16), as on
 * the page's own method.
 */
function SubRecipeSteps({
  recipe,
  anchor,
  linked,
  units,
}: {
  recipe: LinkedRecipe;
  /** Makes its steps' element IDs, apart from the page's own "step-1". */
  anchor: string;
  linked: Readonly<Record<string, LinkedRecipe>>;
  units: UnitSystem;
}) {
  const { ingredients, directions } = recipe;
  const uses = useMemo(
    () => usesByStep(ingredients, directions, linked),
    [ingredients, directions, linked],
  );
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const scaling = { factor: 1, units, held: AS_WRITTEN_HELD };
  // As the page's own steps show theirs (U70); the choice is made there.
  const [mode] = useStepIngredients();
  const texts = useMemo(
    () =>
      mode === "text"
        ? stepTexts(uses, ingredients, directions, { factor: 1, units, held: AS_WRITTEN_HELD })
        : null,
    [mode, uses, ingredients, directions, units],
  );
  const stepAnchor = (n: number) => `${anchor}-step-${n}`;
  const numbers = useMemo(() => stepNumbersOf(directions), [directions]);
  return (
    <ol className={styles.steps}>
      {directions
        .filter((step) => !step.heading)
        .map((step) => {
          const used = uses.get(step.id) ?? [];
          const number = numbers.get(step.id) ?? null;
          const listId = `${anchor}-uses-${step.id}`;
          const isOpen = mode === "under" || (mode === "off" && open.has(step.id));
          const inText = texts?.get(step.id);
          const show = (from: number, to: number) =>
            showStepText(step.text, from, to, inText?.added ?? [], scaling);
          return (
            <li
              key={step.id}
              id={number === null ? undefined : stepAnchor(number)}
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
                {/* Times start timers here too (U11), named for the linked recipe. */}
                <LinkedParts
                  text={step.text}
                  parts={
                    stepParts(step.text, (_, from, to) => show(from, to)) ?? [
                      { line: show(0, step.text.length) },
                    ]
                  }
                  links={step.links}
                  linked={linked}
                  renderTime={(time) => (
                    <TimeLink
                      time={time}
                      stepText={step.text}
                      number={number ?? 0}
                      recipeTitle={recipe.title}
                      atStep={false}
                    />
                  )}
                />
                {step.linkedRecipeId ? (
                  <StepLink targetId={step.linkedRecipeId} linked={linked} />
                ) : null}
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
                    stepAnchor={stepAnchor}
                  />
                ) : null}
              </div>
            </li>
          );
        })}
    </ol>
  );
}
