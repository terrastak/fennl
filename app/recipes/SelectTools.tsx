import { useEffect, useId, useRef, useState } from "react";
import { MAX_PRINT_RECIPES } from "../../shared/print";
import { CategoryCombobox } from "../categories/CategoryCombobox";
import {
  fileRecipes,
  unfileRecipes,
  type CategoryNode,
  type CategoryTree,
  type Plan,
} from "../categories/tree";
import { LAPTOP_ICONS } from "./laptopIcons";
import { LaptopIcon } from "./LaptopIcon";
import listStyles from "./list.module.css";
import { planContext, trashPlan } from "./selection";

// Choosing recipes in the list (U31, owner's choices 2026-12-01): Select, just left of Filters
// and looking like it, shows a tick box on every recipe shown. On a computer its options open to
// its left, so Select itself never moves, nearest first: Select all, Select none, Print, Change
// category, Trash, read outward from Select; pressing Select again ends choosing (U36, owner's
// choices 2026-12-02: no Close beside it).
// Print, Change category and Trash are greyed out until a recipe is ticked, so ticking the first
// one moves nothing. Trash moves them at once, with Undo; Change category opens one list of the
// categories, ticked where every chosen recipe is in it and a dash where only some are, to add
// them or take them out with a tap, and a box for a new one. On a phone Select sits beside the
// order, and the options take the line under the heading.

const recipesText = (n: number) => `${n} ${n === 1 ? "recipe" : "recipes"}`;

export interface Selection {
  /** The recipes ticked, among those shown (not new recipes still drafts). */
  chosen: string[];
  /** How many could be ticked. */
  total: number;
  selectAll: () => void;
  selectNone: () => void;
  print: () => void;
  /** Saves a change to the chosen recipes with Undo, as the list's undo bar shows it. */
  run: (plan: Plan, message: string) => Promise<boolean>;
  tree: CategoryTree | null;
  editable: boolean;
  close: () => void;
}

const SELECT_ICON =
  "M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM8.5 12l2.5 2.5 4.5-5";
const CATEGORY_ICON = "M3 12V4h8l10 10-8 8zM7.5 7.5h.01";

/** Select: shows the tick boxes, or (lit while selecting) puts them away again. */
export function SelectButton({ selecting, onClick }: { selecting: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`${listStyles.tool} ${selecting ? listStyles.toolOn : ""}`}
      aria-pressed={selecting}
      onClick={onClick}
    >
      <LaptopIcon path={SELECT_ICON} />
      {/* As wide as its bold self from the start, so lighting up moves nothing (U36). */}
      <span className={listStyles.steadyLabel} data-label="Select">
        Select
      </span>
    </button>
  );
}

/**
 * Select's options. On a computer they sit to Select's left, nearest first (Select all, Select
 * none, Print, Change category, Trash, read outward from Select), with no Close: Select itself
 * ends choosing (U36). `compact` (a phone's line under the heading, where Select is hidden while
 * choosing) says how many are chosen first, uses short words for selecting all and none, and
 * ends with Close.
 */
export function SelectActions({
  selection,
  compact = false,
}: {
  selection: Selection;
  compact?: boolean;
}) {
  const { chosen, total, editable } = selection;
  const none = chosen.length === 0;
  const tooMany = chosen.length > MAX_PRINT_RECIPES;
  const trash = async () => {
    if (none) return;
    const plan = trashPlan(chosen, Date.now());
    const message = `Moved ${chosen.length === 1 ? "1 recipe" : `${chosen.length} recipes`} to Trash.`;
    if (await selection.run(plan, message)) selection.selectNone();
  };
  const selectAll = (
    <button
      key="all"
      type="button"
      className={listStyles.selectLink}
      disabled={chosen.length === total || total === 0}
      onClick={selection.selectAll}
    >
      {compact ? "All" : "Select all"}
    </button>
  );
  const selectNone = (
    <button
      key="none"
      type="button"
      className={listStyles.selectLink}
      disabled={none}
      onClick={selection.selectNone}
    >
      {compact ? "None" : "Select none"}
    </button>
  );
  const rule = <span key="rule" className={listStyles.selectRule} aria-hidden="true" />;
  const print = (
    <button
      key="print"
      type="button"
      className={listStyles.tool}
      disabled={none || tooMany}
      title={tooMany ? `A printout holds ${MAX_PRINT_RECIPES} recipes at most.` : undefined}
      onClick={selection.print}
    >
      <LaptopIcon path={LAPTOP_ICONS.print} />
      Print
    </button>
  );
  const category = selection.tree ? (
    <ChangeCategory
      key="category"
      tree={selection.tree}
      selection={selection}
      disabled={none || !editable}
    />
  ) : null;
  const trashButton = (
    <button
      key="trash"
      type="button"
      className={`${listStyles.tool} ${listStyles.toolDanger}`}
      disabled={none || !editable}
      onClick={() => void trash()}
    >
      <LaptopIcon path={LAPTOP_ICONS.trash} />
      Trash
    </button>
  );
  const nearestFirst = [selectAll, selectNone, rule, print, category, trashButton];
  return (
    <div
      className={`${listStyles.selectActions} ${compact ? listStyles.selectCompact : ""}`}
      role="group"
      aria-label="Selected recipes"
    >
      {compact ? (
        <>
          <span className={listStyles.selectCount} aria-live="polite">
            {chosen.length} selected
          </span>
          {nearestFirst}
          <button type="button" className={listStyles.tool} onClick={selection.close}>
            <LaptopIcon path={LAPTOP_ICONS.x} />
            Close
          </button>
        </>
      ) : (
        // To Select's left, read outward from it: the nearest first (U36).
        [...nearestFirst].reverse()
      )}
    </div>
  );
}

/** Whether every, some or none of the chosen recipes are filed under a category. */
function filed(node: CategoryNode, chosen: string[]): "all" | "some" | "none" {
  const n = chosen.filter((id) => node.recipeIds.has(id)).length;
  return n === 0 ? "none" : n === chosen.length ? "all" : "some";
}

/**
 * Change category: a list of every category under its button, each ticked where every chosen
 * recipe is in it and a dash where only some are; a tap adds them all, or takes them all out
 * when every one is in it. A box at the end adds them to a new category (or one typed).
 */
function ChangeCategory({
  tree,
  selection,
  disabled,
}: {
  tree: CategoryTree;
  selection: Selection;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { chosen } = selection;

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Escape closes this list first, not selecting as a whole.
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  // Nothing chosen any more (Select none, or all moved to Trash): the list closes.
  const shut = open && (disabled || chosen.length === 0);
  if (shut) setOpen(false);

  const toggle = (node: CategoryNode) => {
    if (filed(node, chosen) === "all") {
      const plan = unfileRecipes(tree, chosen, node, planContext());
      void selection.run(plan, `Took ${recipesText(plan.removed.length)} out of ${node.path}.`);
    } else {
      const plan = fileRecipes(tree, chosen, node.names, planContext());
      void selection.run(plan, `Added ${recipesText(plan.added.length)} to ${node.path}.`);
    }
  };
  const addTo = (names: string[]) => {
    const plan = fileRecipes(tree, chosen, names, planContext());
    void selection.run(plan, `Added ${recipesText(plan.added.length)} to ${names.join(" › ")}.`);
  };

  return (
    <div ref={wrap} className={listStyles.menuWrap} data-popup-open={open || undefined}>
      <button
        ref={button}
        type="button"
        className={listStyles.tool}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <LaptopIcon path={CATEGORY_ICON} />
        Change category
      </button>
      {open ? (
        <div id={listId} className={`${listStyles.menu} ${listStyles.categoryMenu}`}>
          <p className={listStyles.menuHeading}>Change category: {recipesText(chosen.length)}</p>
          {tree.nodes.length > 0 ? (
            <ul className={listStyles.categoryChoices}>
              {tree.nodes.map((node) => {
                const state = filed(node, chosen);
                return (
                  <li key={node.key} style={{ paddingLeft: `${node.depth * 1.25}rem` }}>
                    <label className={listStyles.categoryChoice}>
                      <input
                        type="checkbox"
                        checked={state === "all"}
                        ref={(box) => {
                          if (box) box.indeterminate = state === "some";
                        }}
                        aria-checked={state === "some" ? "mixed" : state === "all"}
                        onChange={() => toggle(node)}
                      />
                      <span>{node.name}</span>
                      {state === "some" ? (
                        <span className={listStyles.categorySome}>
                          {chosen.filter((id) => node.recipeIds.has(id)).length} of {chosen.length}
                        </span>
                      ) : null}
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <div className={listStyles.categoryNew}>
            <CategoryCombobox tree={tree} label="New category" closeOnChoose onChoose={addTo} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
