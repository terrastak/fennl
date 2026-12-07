import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { activeSyncClient, useCategorySuggestions, useCategoryTree } from "../sync/useSync";
import { CategoryCombobox } from "./CategoryCombobox";
import { CategoryFlyout } from "./CategoryFlyout";
import styles from "./categories.module.css";
import { CATEGORY_SEPARATOR } from "../../shared/recipe";
import { fileRecipes, pathKey, unfileRecipes, type CategoryNode, type PlanContext } from "./tree";
import { UndoBar } from "./UndoBar";
import { DoneBar } from "../ui/DoneBar";
import { LaptopIcon } from "../recipes/LaptopIcon";
import { LAPTOP_ICONS } from "../recipes/laptopIcons";
import { useUndoable } from "./useUndoable";

// A recipe's categories in the editor (phase C7): its categories as chips to remove, and a box
// to find or add one. Each change saves straight away, except in the recipe editor since U27
// part 3, where they go into the draft (`draft`): ticks, chips and suggestions change its paths,
// a new name only adds a path (the category is made at Done), and the bar's Undo takes them back.

/** The recipe editor's draft categories (U27 part 3). */
export interface DraftCategories {
  /** The recipe's categories in the draft, as paths of names. */
  paths: string[][];
  onChange: (paths: string[][]) => void;
}

/** A path's chip: its names, or the category's own when it exists ("Fish & Seafood"). */
interface Chip {
  key: string;
  path: string;
  names: string[];
  node: CategoryNode | null;
}

function planContext(): PlanContext {
  return { me: activeSyncClient()?.userId ?? "", now: Date.now() };
}

export function RecipeCategories({
  recipeId,
  disabled,
  inEditor = false,
  compact = false,
  flyoutButton,
  draft,
}: {
  recipeId: string;
  disabled: boolean;
  /**
   * In the recipe editor, which on a laptop (U23) draws them as a white box under the heading,
   * the suggestions as soft chips with a + beside the box, and "Added to …" in the shared done
   * bar. Phones look as before either way.
   */
  inEditor?: boolean;
  /**
   * The recipe editor on a laptop since U27: no white frame, in the editor's wide column beside
   * where it's from; "+ Add a category" after the chips opens the flyout (CategoryFlyout.tsx) in
   * place of the box to type in, and the suggestions stay under the chips.
   */
  compact?: boolean;
  /** Only the laptop editor's panel, opened from this button (the recipe page's Change, owner's
   * choice 2026-12-05: the same panel as the editor). Each tick changes the recipe at once. */
  flyoutButton?: { content: ReactNode; className: string };
  /** In the recipe editor since U27 part 3: changes go into the draft, not straight away. */
  draft?: DraftCategories;
}) {
  const tree = useCategoryTree();
  const { done, failed, run, undo } = useUndoable();
  // In the editor's draft: a category taken out, with Undo (owner's choice 2026-12-07, as a photo
  // removed has; the bar's Undo and Redo are gone on a laptop). "Undone." once used.
  const [takenOut, setTakenOut] = useState<{ names: string[]; path: string; at: number } | null>(
    null,
  );
  const suggested = useCategorySuggestions(recipeId);
  const row = useRef<HTMLDivElement>(null);
  // On a laptop "+ Add a category" comes first, so a category added never moves it (owner's choice
  // 2026-12-05: "the user has to chase the add a category button around the screen"); the chips
  // follow it, then the suggestions, on the chips' last line, as many as fit there: they're looked
  // up after the page draws, so they never start a line of their own and push what's below down
  // (U29). The rest are in the menu. After every render, before it's drawn: the chips and the
  // suggestions change with the draft.
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const fit = () => {
      const items = [...el.querySelectorAll<HTMLElement>("[data-suggestion]")];
      // The last line "+ Add a category" and the chips after it take.
      const placed = [
        ...el.querySelectorAll<HTMLElement>("[data-add-category], li:not([data-suggestion])"),
      ];
      const anchor = placed[placed.length - 1];
      for (const item of items) item.hidden = false;
      if (!anchor || items.length === 0) return;
      const line = anchor.getBoundingClientRect();
      let full = false;
      for (const item of items) {
        full ||= item.getBoundingClientRect().top >= line.top + line.height / 2;
        item.hidden = full;
      }
    };
    fit();
    // Again when the column changes width (the window) or "+ Add a category" and the chips change
    // size (the fonts arriving), never for the row's own height, which the hiding changes.
    let width = el.getBoundingClientRect().width;
    const watch = new ResizeObserver((entries) => {
      const now = el.getBoundingClientRect().width;
      if (now !== width || entries.some((entry) => entry.target !== el)) {
        width = now;
        fit();
      }
    });
    watch.observe(el);
    for (const part of el.querySelectorAll("[data-add-category], li:not([data-suggestion])")) {
      watch.observe(part);
    }
    return () => watch.disconnect();
  });
  const sectionClass = `${styles.recipeCategories} ${inEditor ? styles.inEditor : ""} ${
    compact ? styles.compact : ""
  }`;
  if (!tree && flyoutButton) {
    // Its button keeps its place while the categories load.
    return (
      <button type="button" className={flyoutButton.className} disabled>
        {flyoutButton.content}
      </button>
    );
  }
  if (!tree) {
    // The editor on a laptop keeps the section's place while the categories load (opened afresh
    // at its address), so Notes under it doesn't move down when they come (U29).
    return compact ? (
      <section className={sectionClass} aria-labelledby="recipe-categories-title">
        <h2 id="recipe-categories-title" className={styles.sectionTitle}>
          Categories
        </h2>
        <div className={styles.editorBox}>
          <div className={styles.chipRow} data-loading="" />
        </div>
      </section>
    ) : null;
  }

  const saved = Boolean(draft) || recipeId in tree.recipeOwners;
  const chips: Chip[] = draft
    ? [...new Map(draft.paths.map((names) => [pathKey(names), names])).entries()].map(
        ([key, names]) => {
          const node = tree.byKey.get(key) ?? null;
          return { key, path: node?.path ?? names.join(CATEGORY_SEPARATOR), names, node };
        },
      )
    : [
        ...new Set(
          tree.links
            .filter((link) => link.recipeId === recipeId)
            .map((link) => tree.byId.get(link.categoryId))
            .filter((node): node is CategoryNode => Boolean(node)),
        ),
      ].map((node) => ({ key: node.key, path: node.path, names: node.names, node }));
  chips.sort((a, b) => a.path.localeCompare(b.path));

  /** Into a category (by its names), or out of one (by its key): the draft's or straight away. */
  const add = (names: string[], path: string) => {
    if (draft) {
      if (!draft.paths.some((p) => pathKey(p) === pathKey(names))) {
        draft.onChange([...draft.paths, names]);
      }
      setTakenOut(null);
      return;
    }
    void run(fileRecipes(tree, [recipeId], names, planContext()), `Added to ${path}.`);
  };
  /** `byChip`: its chip's ✕, which says so with Undo in the draft (not a tick in the panel). */
  const remove = (chip: Chip, byChip = false) => {
    if (draft) {
      draft.onChange(draft.paths.filter((p) => pathKey(p) !== chip.key));
      if (byChip) {
        setTakenOut((was) => ({ names: chip.names, path: chip.path, at: (was?.at ?? 0) + 1 }));
      }
      return;
    }
    if (chip.node) {
      void run(
        unfileRecipes(tree, [recipeId], chip.node, planContext()),
        `Taken out of ${chip.path}.`,
      );
    }
  };

  // Suggestions are the person's own categories (phase C13c); one gone since is skipped.
  const taken = new Set(chips.map((chip) => chip.key));
  const suggestions: CategoryNode[] = [];
  for (const path of suggested) {
    const node = tree.byKey.get(path.toLocaleLowerCase());
    if (node && !taken.has(node.key)) suggestions.push(node);
  }

  const canSuggest = saved && !disabled && suggestions.length > 0;

  if (flyoutButton) {
    return (
      <>
        <CategoryFlyout
          tree={tree}
          ticked={taken}
          suggestions={suggestions}
          disabled={disabled || !saved}
          button={flyoutButton}
          panelLabel="Categories"
          onTick={(node, on) => {
            if (on) add(node.names, node.path);
            else remove({ key: node.key, path: node.path, names: node.names, node });
          }}
          onCreate={(names) => add(names, names.join(CATEGORY_SEPARATOR))}
        />
        {failed ? (
          <span role="alert" className={styles.hint}>
            That couldn&rsquo;t be saved just now. Please try again.
          </span>
        ) : null}
      </>
    );
  }
  const suggestionButton = (node: CategoryNode) => (
    <button type="button" className={styles.suggestion} onClick={() => add(node.names, node.path)}>
      <span aria-hidden="true" className={styles.plusWord}>
        +{" "}
      </span>
      {inEditor ? <LaptopIcon path={LAPTOP_ICONS.plus} /> : null}
      {node.path}
      <span className="visually-hidden">: add this category</span>
    </button>
  );

  const chipList =
    chips.length > 0 ? (
      <ul className={styles.chips} aria-label="This recipe's categories">
        {chips.map((chip) => (
          <li key={chip.key} className={styles.chip}>
            {chip.path}
            <button
              type="button"
              className={styles.chipRemove}
              disabled={disabled}
              onClick={() => remove(chip, true)}
            >
              <span aria-hidden="true" className={styles.times}>
                ×
              </span>
              {inEditor ? <LaptopIcon path={LAPTOP_ICONS.x} /> : null}
              <span className="visually-hidden">Take out of {chip.path}</span>
            </button>
          </li>
        ))}
      </ul>
    ) : null;

  return (
    <section className={sectionClass} aria-labelledby="recipe-categories-title">
      <h2 id="recipe-categories-title" className={styles.sectionTitle}>
        Categories
      </h2>
      <div className={styles.editorBox}>
        {/* A phone's "Add a category" box (and the Change window's) comes first too, so the chips
            and suggestions under it never move it (owner's choice 2026-12-05). */}
        {compact ? null : (
          <CategoryCombobox
            tree={tree}
            label="Add a category"
            // Its list would cover the chips under it: it closes once one is chosen.
            closeOnChoose
            exclude={chips.map((chip) => chip.key)}
            disabled={disabled || !saved}
            onChoose={(names) => add(names, names.join(CATEGORY_SEPARATOR))}
          />
        )}
        {compact ? (
          <div className={styles.chipRow} ref={row}>
            {saved ? (
              <CategoryFlyout
                tree={tree}
                ticked={taken}
                suggestions={suggestions}
                disabled={disabled}
                onTick={(node, on) => {
                  if (on) add(node.names, node.path);
                  else remove({ key: node.key, path: node.path, names: node.names, node });
                }}
                onCreate={(names) => add(names, names.join(CATEGORY_SEPARATOR))}
              />
            ) : null}
            {chipList}
            {canSuggest ? (
              <ul className={styles.chips} aria-label="Suggested from similar recipes">
                {suggestions.map((node) => (
                  <li key={node.key} data-suggestion="">
                    {suggestionButton(node)}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : (
          chipList
        )}
        {canSuggest && !compact ? (
          <div className={styles.suggestions}>
            <p id="suggested-title" className={styles.hint}>
              Suggested, from recipes with similar ingredients:
            </p>
            <ul className={styles.chips} aria-labelledby="suggested-title">
              {suggestions.map((node) => (
                <li key={node.key}>{suggestionButton(node)}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {!saved ? <p className={styles.hint}>Give the recipe a title first.</p> : null}
        {draft ? (
          takenOut ? (
            <DoneBar
              message={takenOut.names.length ? `Taken out of ${takenOut.path}.` : "Undone."}
              onUndo={
                takenOut.names.length
                  ? () => {
                      const names = takenOut.names;
                      if (!draft.paths.some((p) => pathKey(p) === pathKey(names))) {
                        draft.onChange([...draft.paths, names]);
                      }
                      setTakenOut({ names: [], path: "", at: 0 });
                    }
                  : null
              }
              undoDisabled={disabled}
              focusKey={takenOut.at}
              className={styles.undoBar}
              undoClassName={styles.undoButton}
            />
          ) : null
        ) : inEditor ? (
          <DoneBar
            message={
              failed ? "That couldn’t be saved just now. Please try again." : (done?.message ?? "")
            }
            problem={failed}
            onUndo={done && done.undo.length > 0 && !failed ? () => void undo() : null}
            undoDisabled={disabled}
            className={styles.undoBar}
            undoClassName={styles.undoButton}
          />
        ) : (
          <UndoBar done={done} failed={failed} onUndo={() => void undo()} disabled={disabled} />
        )}
      </div>
    </section>
  );
}
