import { countFeature } from "../usage/count";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  addCategory,
  deleteCategory,
  moveCategory,
  newCategoryBefore,
  parsePath,
  pathKey,
  placeCategory,
  renameCategory,
  restamp,
  type CategoryNode,
  type PlanContext,
} from "../categories/tree";
import { CATEGORY_SEPARATOR as SEPARATOR } from "../../shared/recipe";
import type { SyncChange } from "../../shared/sync";
import { parseSearch, searchKey, UNFILED } from "../recipes/filters";
import {
  ALL_RECIPES,
  categoryCount,
  pickCategory,
  pickedList,
  showingEverything,
} from "../recipes/library";
import { useLibrary } from "../recipes/libraryContext";
import { usePointer } from "../recipes/usePointer";
import { usePath } from "../navigation";
import { Link } from "../router";
import { canEdit } from "../sync/status";
import { activeSyncClient, saveChanges, useDrafts, useSyncStatus } from "../sync/useSync";
import { CategoryMenu, DeleteQuestion, NameBox } from "./CategoryEditing";
import editStyles from "./categoryEditing.module.css";
import styles from "./Library.module.css";
import { keepOpen, moveOpen, rememberedOpen } from "./openCategories";
import { QuickSearches } from "./QuickSearches";
import { titleIfCut } from "./titleIfCut";
import { takeSearchFocus, TYPE_EVENT } from "./typeToSearch";
import { scrollParent, useCategoryDrag, type DragState } from "./useCategoryDrag";

// The recipe box in the left panel on a computer (U17, owner's choices 2026-11-04): search,
// the quick searches (U18, QuickSearches.tsx) and every category with how many recipes it has,
// always in view and one click each. The counts follow the words searched for and the tick lines
// that are on; a category with nothing that matches is faint, never hidden. It shows on every
// page: a click from another page goes to the recipe list with that list picked. Categories are
// put in order by dragging them with the mouse (useCategoryDrag.ts); a move is taken back by
// dragging it back (U18). On a laptop they're edited in the panel itself (U47, CategoryEditing.tsx):
// + Add, a slow second click (or F2) to rename, and a right-click menu with Delete….

/** A name box in the panel: renaming a category, or adding one inside another (null: the top). */
type Editing =
  | { kind: "rename"; key: string; text: string }
  | { kind: "add"; parent: string | null; text: string }
  | null;

/** How long Undo stays in the heading's place after deleting. */
const UNDO_FOR = 10_000;
/** A second click on the picked category, alone after this long, renames it (as Finder does). */
const SLOW_CLICK = 500;
/** focusKey for + Add itself (after a new category's name is left). */
const ADD = "\u0000add";

/** Who is moving categories, and when. */
function planContext(): PlanContext {
  return { me: activeSyncClient()?.userId ?? "", now: Date.now() };
}

/** A row's count, said in full to screen readers ("6 recipes"). */
export function Count({ n }: { n: number | undefined }) {
  if (n === undefined) return null;
  return (
    <>
      <span className={styles.count} aria-hidden="true">
        {n}
      </span>
      <span className="visually-hidden">
        , {n} {n === 1 ? "recipe" : "recipes"}
      </span>
    </>
  );
}

/**
 * The search box: at the top of the left panel on a computer, and at the top of the recipe list
 * on a phone (with what it searches in: "Search 827 recipes", "Search in Dessert"). Typing
 * searches at once.
 */
export function LibrarySearch({
  variant = "side",
  placeholder = "Search recipes",
}: {
  variant?: "side" | "phone";
  placeholder?: string;
}) {
  const library = useLibrary();
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(library.query);

  // "/" pressed on a phone-sized page with a keyboard opens the recipe list to search there.
  useEffect(() => {
    if (variant === "phone" && takeSearchFocus()) box.current?.focus();
  }, [variant]);

  // The address changed (Back, a saved search, a link): show what it searches for.
  const { query } = library;
  const [seen, setSeen] = useState(query);
  if (seen !== query) {
    setSeen(query);
    if (text.trim() !== query.trim()) setText(query);
  }

  const type = (value: string) => {
    // Usage (H4): one search each time the box goes from empty to words.
    if (!text.trim() && value.trim()) countFeature("search");
    setText(value);
    library.show(value, library.filters, { replace: true });
  };

  // Typing on the recipe list goes straight into this box (Library's type-to-search below).
  useEffect(() => {
    const onType = (event: Event) => {
      const char = (event as CustomEvent<string>).detail;
      const input = box.current;
      if (!input || input.getClientRects().length === 0) return;
      input.focus();
      // Put in at once, caret at the end, so the next letter typed lands after it.
      const value = input.value + char;
      input.value = value;
      input.setSelectionRange(value.length, value.length);
      type(value);
    };
    window.addEventListener(TYPE_EVENT, onType);
    return () => window.removeEventListener(TYPE_EVENT, onType);
  });

  return (
    <form
      role="search"
      aria-label="Recipes"
      className={variant === "side" ? styles.search : `${styles.search} ${styles.phoneSearch}`}
      onSubmit={(event) => event.preventDefault()}
    >
      <SearchIcon />
      <label htmlFor={id} className="visually-hidden">
        Search recipes
      </label>
      <input
        ref={box}
        id={id}
        type="search"
        data-shell-search={variant === "side" ? "side" : "list"}
        data-type-to-search=""
        className={styles.field}
        value={text}
        placeholder={placeholder}
        autoComplete="off"
        enterKeyHint="search"
        onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && text) {
            e.preventDefault();
            type("");
          }
        }}
      />
      {text ? (
        <button
          type="button"
          className={styles.clear}
          aria-label="Clear search"
          onClick={() => {
            type("");
            box.current?.focus();
          }}
        >
          <CrossIcon />
        </button>
      ) : (
        <kbd className={styles.key} title="Press / to search">
          <span aria-hidden="true">/</span>
          <span className="visually-hidden">Press slash to search</span>
        </kbd>
      )}
    </form>
  );
}

export function Library() {
  const library = useLibrary();
  const { query, filters, counts, tree, onList } = library;
  const drafts = useDrafts()?.length ?? 0;
  const onDrafts = usePath() === "/drafts";
  const [open, setOpen] = useState(rememberedOpen);
  const panel = useRef<HTMLDivElement>(null);
  const editable = canEdit(useSyncStatus());
  // Scrolled down: the top edge fades too, rather than cutting a row in half.
  const [scrolled, setScrolled] = useState(false);
  const laptop = usePointer();
  const [editing, setEditing] = useState<Editing>(null);
  const [menu, setMenu] = useState<{ key: string; x: number; y: number; row: HTMLElement } | null>(
    null,
  );
  const [asking, setAsking] = useState<{ key: string; row: HTMLElement } | null>(null);
  const [undone, setUndone] = useState<{
    key: string;
    message: string;
    undo: SyncChange[];
  } | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const slowClick = useRef<() => void>(undefined);
  /** A category to give the focus to once it's drawn (after renaming, adding or Undo). */
  const focusKey = useRef<string | null>(null);

  const searches = library.saved.searches ?? [];
  const here = searchKey(query, filters);
  const savedHere = onList
    ? searches.find((s) => {
        const parsed = parseSearch(s.query);
        return searchKey(parsed.q, parsed.filters) === here;
      })
    : undefined;
  // The saved search the heading names (U20): exactly this list, or chosen and changed since.
  const shownSearch =
    savedHere ?? (onList ? searches.find((s) => s.id === library.chosenSearch) : undefined);
  const picked = pickedList(filters);
  // One row is the list shown: a saved search the heading names, else the list or category.
  const current = (kind: "all" | string) => {
    if (!onList || shownSearch) return false;
    // "All recipes" starts fresh, so it's the list shown only when nothing is searched or on.
    if (kind === "all") return showingEverything(query, filters);
    return picked.kind === "category" && picked.key === kind;
  };

  // The picked category is open, inside whatever it's in, so it and what's inside it can be
  // seen, unless the person closes one while it's picked (kept until another is picked).
  const pickedKey = picked.kind === "category" ? picked.key : "";
  const [closedHere, setClosedHere] = useState<{ picked: string; keys: Set<string> }>({
    picked: pickedKey,
    keys: new Set(),
  });
  const closed = closedHere.picked === pickedKey ? closedHere.keys : new Set<string>();
  const shownOpen = new Set(open);
  const pickedNode = pickedKey ? tree?.byKey.get(pickedKey) : undefined;
  if (pickedNode && pickedNode.children.length > 0 && !closed.has(pickedNode.key)) {
    shownOpen.add(pickedNode.key);
  }
  for (let node = pickedNode?.parent; node; node = node.parent) {
    if (!closed.has(node.key)) shownOpen.add(node.key);
  }
  const toggleOpen = (key: string) => {
    const next = new Set(shownOpen);
    const nextClosed = new Set(closed);
    if (next.has(key)) {
      next.delete(key);
      nextClosed.add(key);
    } else {
      next.add(key);
      nextClosed.delete(key);
    }
    setOpen(next);
    keepOpen(next);
    setClosedHere({ picked: pickedKey, keys: nextClosed });
  };

  // The row of the list shown is brought into the panel's view when it changes (and when the
  // page opens), only if it's out of view, so nothing jumps.
  const currentRow = !onList
    ? ""
    : shownSearch
      ? `saved:${shownSearch.id}`
      : picked.kind === "category"
        ? picked.key
        : picked.kind;
  const hasTree = !!tree;
  useEffect(() => {
    const nav = panel.current;
    const element = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !element) return;
    const box = scrollParent(nav);
    const view = box.getBoundingClientRect();
    const row = element.getBoundingClientRect();
    // Clear of the fades at the panel's top and bottom.
    const fade = parseFloat(getComputedStyle(nav).scrollPaddingBottom) || 0;
    const fadeTop = parseFloat(getComputedStyle(nav).scrollPaddingTop) || 0;
    if (row.top < view.top + fadeTop) box.scrollTop -= view.top + fadeTop - row.top;
    else if (row.bottom > view.bottom - fade) box.scrollTop += row.bottom - (view.bottom - fade);
  }, [currentRow, hasTree]);

  /**
   * After a category moved from key `from` to `to`: what was open inside it stays open, and the
   * list keeps showing it if it (or something inside it) was shown or filtered on: its path, and
   * so the address, changed. The new address is made once the categories have the new path, as
   * the address is written from them.
   */
  const follow = useRef<{ from: string; to: string } | null>(null);
  const followMove = (from: string, to: string, opened: Set<string>) => {
    const next = moveOpen(opened, from, to);
    setOpen(next);
    keepOpen(next);
    follow.current = { from, to };
  };
  // Checked after every render (setOpen above makes one), so it runs whichever comes first:
  // the categories changing, or the move's save finishing.
  useLayoutEffect(() => {
    const move = follow.current;
    if (!move || !tree?.byKey.has(move.to)) return;
    follow.current = null;
    const { from, to } = move;
    const moved = (key: string) =>
      key === from || key.startsWith(`${from}${SEPARATOR}`) ? to + key.slice(from.length) : key;
    const next = {
      ...filters,
      category: filters.category === UNFILED ? UNFILED : moved(filters.category),
      alsoIn: filters.alsoIn.map(moved),
      notIn: filters.notIn.map(moved),
    };
    const changed =
      next.category !== filters.category ||
      next.alsoIn.some((key, i) => key !== filters.alsoIn[i]) ||
      next.notIn.some((key, i) => key !== filters.notIn[i]);
    if (onList && changed) library.show(query, next, { replace: true });
  });

  const { drag, onPointerDown } = useCategoryDrag({
    tree,
    enabled: editable && editing === null,
    scroller: panel,
    onDrop: (node, drop) => {
      if (!tree) return;
      const ctx = planContext();
      const plan =
        drop.kind === "inside"
          ? moveCategory(tree, node, drop.target, ctx)
          : placeCategory(tree, node, drop.place, ctx);
      // Where it went is opened, so it can be seen there.
      const parent = drop.kind === "inside" ? drop.target : drop.place.parent;
      const opened = new Set(shownOpen);
      if (parent) opened.add(parent.key);
      const from = node.key;
      const to = pathKey([...(parent?.names ?? []), node.name]);
      if (plan.changes.length === 0) return;
      void saveChanges(plan.changes).then((ok) => {
        if (ok) followMove(from, to, opened);
      });
    },
  });

  const countOf = (node: CategoryNode) => (counts ? categoryCount(counts, node.key) : undefined);

  // --- Editing in the panel (U47) ---------------------------------------------------------------
  const editsHere = laptop && editable;
  const linkOf = (key: string) =>
    panel.current?.querySelector<HTMLElement>(`[data-cat-key="${CSS.escape(key)}"] a`) ?? null;
  // The category waiting for the focus gets it once it's drawn.
  useLayoutEffect(() => {
    if (focusKey.current === null) return;
    const link = focusKey.current === ADD ? addButton.current : linkOf(focusKey.current);
    if (!link) return;
    focusKey.current = null;
    link.focus();
  });
  useEffect(() => {
    if (!undone) return;
    const timer = window.setTimeout(() => setUndone(null), UNDO_FOR);
    return () => window.clearTimeout(timer);
  }, [undone]);
  const cancelSlowClick = () => {
    slowClick.current?.();
    slowClick.current = undefined;
  };
  useEffect(() => cancelSlowClick, []);

  /** What a typed name would do: nothing yet, a problem, or a note on what it joins. */
  const checkName = (parentNames: string[], text: string, self: CategoryNode | null) => {
    if (!text.trim()) return { name: null, note: "", problem: false };
    const names = parsePath(text);
    if (names?.length !== 1) {
      return { name: null, note: "A name can’t contain › or >.", problem: true };
    }
    const name = names[0] ?? "";
    const there = tree?.byKey.get(pathKey([...parentNames, name]));
    if (there && !self) {
      return { name, note: `There’s already a ${there.name} here.`, problem: true };
    }
    if (there && there !== self) {
      return {
        name,
        note: `There’s already a ${there.name} here, so the two will show as one.`,
        problem: false,
      };
    }
    return { name, note: "", problem: false };
  };

  const startRename = (node: CategoryNode) => {
    cancelSlowClick();
    setMenu(null);
    setAsking(null);
    setEditing({ kind: "rename", key: node.key, text: node.name });
  };
  const startAdd = (parent: CategoryNode | null) => {
    setMenu(null);
    setAsking(null);
    setUndone(null);
    if (parent && !shownOpen.has(parent.key)) toggleOpen(parent.key);
    setEditing({ kind: "add", parent: parent?.key ?? null, text: "" });
  };
  const stopEditing = (focus: string | null) => {
    focusKey.current = focus;
    setEditing(null);
  };

  const saveRename = (node: CategoryNode, text: string) => {
    const { name } = checkName(node.names.slice(0, -1), text, node);
    if (!tree || !name || name === node.name) return stopEditing(node.key);
    const from = node.key;
    const to = pathKey([...node.names.slice(0, -1), name]);
    stopEditing(to);
    const opened = new Set(shownOpen);
    void saveChanges(renameCategory(node, name, planContext()).changes).then((ok) => {
      if (ok && to !== from) followMove(from, to, opened);
    });
  };
  const saveAdd = (parentKey: string | null, text: string) => {
    const parent = parentKey ? (tree?.byKey.get(parentKey) ?? null) : null;
    const { name, problem } = checkName(parent?.names ?? [], text, null);
    if (!tree || !name || problem) return stopEditing(parentKey ?? ADD);
    stopEditing(pathKey([...(parent?.names ?? []), name]));
    void saveChanges(addCategory(tree, parent, name, planContext()).changes);
  };
  const deleteNow = (node: CategoryNode) => {
    if (!tree) return;
    setAsking(null);
    const plan = deleteCategory(tree, node, planContext());
    const gone = (key: string) => key === node.key || key.startsWith(`${node.key}${SEPARATOR}`);
    void saveChanges(plan.changes).then((ok) => {
      if (!ok) return;
      setUndone({ key: node.key, message: `Deleted ${node.name}.`, undo: plan.undo });
      // The list was showing it (or something inside it): it shows without it now.
      if (
        onList &&
        (gone(filters.category) || filters.alsoIn.some(gone) || filters.notIn.some(gone))
      ) {
        library.show(
          query,
          {
            ...filters,
            category: gone(filters.category) ? "" : filters.category,
            alsoIn: filters.alsoIn.filter((key) => !gone(key)),
            notIn: filters.notIn.filter((key) => !gone(key)),
          },
          { replace: true },
        );
      }
    });
  };
  const undoDelete = () => {
    if (!undone) return;
    const { undo, key } = undone;
    focusKey.current = key;
    setUndone(null);
    void saveChanges(restamp(undo, Date.now()));
  };
  const closeMenu = (refocus: boolean) => {
    if (refocus) menu?.row.querySelector<HTMLElement>("a")?.focus();
    setMenu(null);
  };
  const cancelDelete = () => {
    asking?.row.querySelector<HTMLElement>("a")?.focus();
    setAsking(null);
  };
  const menuNode = menu ? tree?.byKey.get(menu.key) : undefined;
  const askingNode = asking?.row.isConnected ? tree?.byKey.get(asking.key) : undefined;

  /** A level's rows, with the new category's name box where it will go while one is added. */
  const levelRows = (siblings: CategoryNode[], parent: CategoryNode | null): ReactNode[] => {
    const rows = siblings.map(row);
    if (editing?.kind !== "add" || editing.parent !== (parent?.key ?? null)) return rows;
    const before = newCategoryBefore(siblings, editing.text);
    const at = before ? siblings.indexOf(before) : siblings.length;
    const check = checkName(parent?.names ?? [], editing.text, null);
    rows.splice(
      at,
      0,
      <li key="new category">
        <div
          className={styles.catRow}
          style={{ "--depth": (parent?.depth ?? -1) + 1 } as CSSProperties}
        >
          <div className={`${styles.cat} ${styles.naming}`}>
            <NameBox
              label={parent ? `New category in ${parent.name}` : "New category"}
              value={editing.text}
              note={check.note}
              problem={check.problem}
              onChange={(text) => setEditing({ ...editing, text })}
              onSave={() => saveAdd(editing.parent, editing.text)}
              onCancel={() => stopEditing(editing.parent ?? ADD)}
            />
          </div>
        </div>
      </li>,
    );
    return rows;
  };

  const row = (node: CategoryNode): ReactNode => {
    const n = countOf(node);
    const isOpen = shownOpen.has(node.key);
    const kids = node.children.length > 0;
    const on = current(node.key);
    const dragged = drag?.node.key === node.key;
    const into =
      drag?.check === "ok" && drag.drop?.kind === "inside" && drag.drop.target.key === node.key;
    const renaming = editing?.kind === "rename" && editing.key === node.key;
    const renameCheck = renaming ? checkName(node.names.slice(0, -1), editing.text, node) : null;
    const addingInside = editing?.kind === "add" && editing.parent === node.key;
    return (
      <li key={node.key}>
        <div
          className={`${styles.catRow} ${dragged ? styles.from : ""} ${into ? styles.into : ""}`}
          style={{ "--depth": node.depth } as CSSProperties}
          data-cat-key={node.key}
          onContextMenu={
            editsHere && !drag
              ? (event) => {
                  if (renaming) return;
                  event.preventDefault();
                  cancelSlowClick();
                  setAsking(null);
                  setMenu({
                    key: node.key,
                    x: event.clientX,
                    y: event.clientY,
                    row: event.currentTarget,
                  });
                }
              : undefined
          }
        >
          {kids ? (
            <button
              type="button"
              className={styles.caret}
              aria-expanded={isOpen}
              aria-label={`${isOpen ? "Hide" : "Show"} what's in ${node.name}`}
              onClick={() => toggleOpen(node.key)}
            >
              <CaretIcon open={isOpen} />
            </button>
          ) : null}
          {renaming ? (
            <div
              className={`${styles.cat} ${styles.naming}`}
              aria-current={on ? "page" : undefined}
            >
              <NameBox
                label={`New name for ${node.name}`}
                value={editing.text}
                note={renameCheck?.note ?? ""}
                problem={renameCheck?.problem ?? false}
                onChange={(text) => setEditing({ ...editing, text })}
                onSave={() => saveRename(node, editing.text)}
                onCancel={() => stopEditing(node.key)}
              />
              <Count n={n} />
            </div>
          ) : (
            <Link
              href={library.hrefFor(query, pickCategory(filters, node.key))}
              className={`${styles.cat} ${n === 0 && !on ? styles.none : ""}`}
              aria-current={on ? "page" : undefined}
              aria-keyshortcuts={editsHere ? "F2" : undefined}
              draggable={false}
              onPointerDown={(event) => onPointerDown(event, node)}
              onClick={(event) => {
                // A category ends the saved search the heading named (U20).
                library.setChosenSearch("");
                // Picking a category shows what's inside it too.
                if (kids && !isOpen) toggleOpen(node.key);
                // A second click on the picked category, alone, renames it after a moment.
                cancelSlowClick();
                const plain = !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
                if (editsHere && on && plain && event.detail === 1) {
                  const away = () => cancelSlowClick();
                  const timer = window.setTimeout(() => startRename(node), SLOW_CLICK);
                  // Anything else pressed meanwhile (a double click too) leaves it be.
                  const listen = window.setTimeout(() =>
                    document.addEventListener("pointerdown", away, { capture: true, once: true }),
                  );
                  slowClick.current = () => {
                    window.clearTimeout(timer);
                    window.clearTimeout(listen);
                    document.removeEventListener("pointerdown", away, true);
                  };
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "F2" && editsHere) {
                  event.preventDefault();
                  startRename(node);
                }
              }}
            >
              <span className={styles.name} onPointerEnter={(e) => titleIfCut(e, node.name)}>
                {node.name}
              </span>
              <Count n={n} />
            </Link>
          )}
        </div>
        {(kids && isOpen) || addingInside ? (
          <ul className={styles.list}>{levelRows(node.children, node)}</ul>
        ) : null}
      </li>
    );
  };

  return (
    <nav aria-label="Recipe box" className={`${styles.library} ${drag ? styles.dragging : ""}`}>
      {onList && (library.recipes?.length ?? 0) > 0 ? (
        <a className={styles.skip} href="#recipe-results">
          Skip to recipes
        </a>
      ) : null}
      {/* All recipes, Drafts and the quick searches stay put; under the line the categories'
          heading stays too, and their rows scroll on their own (owner's choices 2026-12-06:
          "they're supposed to be quick"). */}
      <div className={styles.top}>
        <ul className={styles.list}>
          <li>
            <Link
              href={library.hrefFor("", ALL_RECIPES)}
              className={styles.tile}
              aria-current={current("all") ? "page" : undefined}
              onClick={() => library.setChosenSearch("")}
            >
              <span className={styles.icon}>
                <BookIcon />
              </span>
              <span className={styles.name}>All recipes</span>
              <Count n={counts?.total} />
            </Link>
          </li>
          {/* The person's drafts (U27 part 3), only while there is one. */}
          {drafts > 0 ? (
            <li>
              <Link
                href="/drafts"
                className={styles.tile}
                aria-current={onDrafts ? "page" : undefined}
              >
                <span className={styles.icon}>
                  <PencilIcon />
                </span>
                <span className={styles.name}>Drafts</span>
                <span className={styles.count} aria-hidden="true">
                  {drafts}
                </span>
                <span className="visually-hidden">, {drafts}</span>
              </Link>
            </li>
          ) : null}
        </ul>
        <QuickSearches shownSearch={shownSearch?.id ?? null} />
      </div>

      {/* On a laptop the heading is there from the start, + Add with it, so nothing moves as
          the categories arrive. */}
      {laptop || (tree && tree.roots.length > 0) ? (
        <div className={`${styles.headingRow} ${styles.catHeading}`}>
          {undone ? (
            // After deleting (U47): Undo for a few seconds, in the heading's place.
            <p className={editStyles.undone} role="status">
              <span className={editStyles.undoneWords}>{undone.message}</span>
              <button type="button" className={styles.edit} onClick={undoDelete}>
                Undo
              </button>
            </p>
          ) : (
            <>
              <h2 className={styles.heading}>Categories</h2>
              {laptop ? (
                <button
                  ref={addButton}
                  type="button"
                  className={styles.edit}
                  aria-label="Add category"
                  disabled={!editable || !tree}
                  onClick={() => startAdd(null)}
                >
                  + Add
                </button>
              ) : (
                <Link href="/categories" className={styles.edit} aria-label="Edit categories">
                  Edit
                </Link>
              )}
            </>
          )}
        </div>
      ) : null}
      <div
        ref={panel}
        className={styles.scroll}
        data-scrolled={scrolled || undefined}
        onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}
      >
        {tree && (tree.roots.length > 0 || editing?.kind === "add") ? (
          <ul className={styles.list}>
            {levelRows(tree.roots, null)}
            {(counts?.unfiled ?? 0) > 0 || current(UNFILED) ? (
              <li>
                <Link
                  href={library.hrefFor(query, pickCategory(filters, UNFILED))}
                  className={`${styles.cat} ${styles.unfiled}`}
                  aria-current={current(UNFILED) ? "page" : undefined}
                  onClick={() => library.setChosenSearch("")}
                >
                  <span className={styles.name}>Not in a category</span>
                  <Count n={counts?.unfiled} />
                </Link>
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>
      {drag
        ? createPortal(<DragOverlay drag={drag} count={countOf(drag.node)} />, document.body)
        : null}
      {menu && menuNode ? (
        <CategoryMenu
          x={menu.x}
          y={menu.y}
          node={menuNode}
          onRename={() => startRename(menuNode)}
          onAddInside={() => startAdd(menuNode)}
          onDelete={() => setAsking({ key: menu.key, row: menu.row })}
          onClose={closeMenu}
        />
      ) : null}
      {askingNode && asking ? (
        <DeleteQuestion
          node={askingNode}
          row={asking.row}
          onDelete={() => deleteNow(askingNode)}
          onCancel={cancelDelete}
        />
      ) : null}
    </nav>
  );
}

/** The category lifted under the mouse, and the line where it would go. */
function DragOverlay({ drag, count }: { drag: DragState; count: number | undefined }) {
  const line = drag.check === "ok" && drag.drop?.kind === "between" ? drag.drop : null;
  const left = Math.max(drag.left, drag.x - drag.grabX + 8);
  return (
    <div aria-hidden="true">
      {line ? (
        <div
          className={styles.dropLine}
          style={
            {
              top: line.y,
              left: drag.left,
              width: drag.span,
              "--depth": line.depth,
            } as CSSProperties
          }
        />
      ) : null}
      <div
        className={styles.lifted}
        data-drag-lifted=""
        // Just under the mouse, so the row it points at stays readable.
        style={{ left, top: drag.y + 6, width: drag.span - 8 }}
      >
        <GripIcon />
        <span className={styles.liftedName}>{drag.node.name}</span>
        {count !== undefined ? <span className={styles.count}>{count}</span> : null}
      </div>
    </div>
  );
}

function GripIcon() {
  return (
    <svg width="10" height="14" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true">
      <circle cx="3.5" cy="3" r="1.5" />
      <circle cx="8.5" cy="3" r="1.5" />
      <circle cx="3.5" cy="8" r="1.5" />
      <circle cx="8.5" cy="8" r="1.5" />
      <circle cx="3.5" cy="13" r="1.5" />
      <circle cx="8.5" cy="13" r="1.5" />
    </svg>
  );
}

function SvgIcon({ size = 16, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function SearchIcon({ size = 17 }: { size?: number }) {
  return (
    <SvgIcon size={size}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </SvgIcon>
  );
}

function BookIcon() {
  return (
    <SvgIcon>
      <path d="M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z" />
      <path d="M5 18a2 2 0 0 1 2-2h11" />
    </SvgIcon>
  );
}

function PencilIcon() {
  return (
    <SvgIcon>
      <path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" />
    </SvgIcon>
  );
}

export function CheckIcon() {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

export function CaretIcon({ open }: { open: boolean }) {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d={open ? "M6 9h12l-6 7z" : "M9 6v12l7-6z"} />
    </svg>
  );
}
