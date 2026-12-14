import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import type { SyncChange } from "../../shared/sync";
import { addBlockedText, RECIPES_STAY } from "../limits/limitText";
import { UsageNote } from "../limits/Usage";
import { reportRefused } from "../limits/reportRefused";
import { useAddBlocked, useUsage } from "../limits/useLimits";
import { UndoBar } from "../categories/UndoBar";
import { useUndoable } from "../categories/useUndoable";
import { navigate, onBeforeLeaving, useSearchString } from "../navigation";
import { FilterBar } from "../recipes/FilterBar";
import { FiltersPanel } from "../recipes/FiltersPanel";
import { ListMenu } from "../recipes/ListMenu";
import { SelectActions, SelectButton, type Selection } from "../recipes/SelectTools";
import { trashPlan } from "../recipes/selection";
import { RemoveIcon } from "../recipes/QuickMenu";
import { useSavedSearchControls } from "../recipes/savedSearchControls";
import {
  activeFilterCount,
  applyFilters,
  filtersToParams,
  pickSurprise,
  UNFILED,
  type RecipeFilters,
} from "../recipes/filters";
import {
  addressCategoryName,
  ALL_RECIPES,
  countLineParts,
  listTitle,
  pickAll,
  outsideCount,
  pickedList,
  recipesText,
} from "../recipes/library";
import { today, useLibrary } from "../recipes/libraryContext";
import { minutesText } from "../recipes/format";
import { CardFace } from "../recipes/CardFace";
import { ListLetters, ViewSwitch } from "../recipes/ListLetters";
import { RecipeRow } from "../recipes/RecipeRow";
import { sourceText } from "../recipes/listSource";
import { fontOf, textWidth, widestText } from "../recipes/measureText";
import { ColumnMenu, ColumnsPanel } from "../recipes/ColumnMenus";
import { RowEditBox, type RowEdit, type RowEditColumn } from "../recipes/RowEdits";
import { useListColumns } from "../recipes/listColumns";
import { isSortBy, sortRecipes, SORTS, type SortBy } from "../recipes/listSort";
import {
  columnWidths,
  fitColumns,
  type ListColumn,
  type ListColumns,
} from "../../shared/listColumns";
import { useListView } from "../recipes/listView";
import { ListPlaceholder } from "../recipes/ListPlaceholder";
import rowStyles from "../recipes/listRows.module.css";
import { titleLetter } from "../../shared/titleOrder";
import { useCoverPreload } from "../recipes/useCoverPreload";
import { usePointer } from "../recipes/usePointer";
import { LaptopIcon } from "../recipes/LaptopIcon";
import { LAPTOP_ICONS } from "../recipes/laptopIcons";
import { forgetTrashed, recentlyTrashed } from "../recipes/trashNotice";
import listStyles from "../recipes/list.module.css";
import styles from "../recipes/recipes.module.css";
import { SAMPLE_COUNT, sampleRecipeChanges } from "../recipes/samples";
import { Link } from "../router";
import { PhotoImage } from "../photos/PhotoImage";
import { printRecipes } from "../print/booklet";
import type { RecipeSummary } from "../sync/dbProtocol";
import { canEdit } from "../sync/status";
import type { SearchHit } from "../sync/search";
import { activeSyncClient, useDrafts, useSyncStatus } from "../sync/useSync";
import { SearchIcon } from "../shell/Library";
import { PhoneLibrary } from "../shell/PhoneLibrary";
import { typeIntoSearch } from "../shell/typeToSearch";
import { useWide } from "../shell/useWide";
import { greetingFor } from "./greeting";

// The recipe list (phase C5): cards from this browser's copy, sorting, the empty state from
// docs/design/design-direction.md, and sample recipes to try. "Add recipe" opens the editor
// (phase C6) on a new recipe. Phase C7 adds the category filter and Select, for filing many
// recipes at once. Phase C8 adds search (app/sync/search.ts) and the rating filter. Phase C13a
// adds the Filters panel (app/recipes/filters.ts). The search and filters are kept in the address
// (?q=, ?category=, ?rating=, and the others filtersToParams writes). U17 (owner's choices
// 2026-11-04) moves the search, quick lists, saved searches and categories into the left panel
// (app/shell/Library.tsx); the list keeps a slim header saying what's shown, with Filters (called
// More filters until U21), the order, Add recipe and a ⋯ menu for the rest. A phone has the
// search box, Filters and a row of categories at the top of the list instead
// (app/shell/PhoneLibrary.tsx). U22: on a computer, Filters shows chips (app/recipes/FilterBar.tsx),
// since U40 between Select and Filters in the list's bar; a phone keeps the Filters sheet.

async function save(change: SyncChange): Promise<boolean> {
  try {
    await activeSyncClient()?.save(change);
    return true;
  } catch {
    return false;
  }
}

const SORT_KEY = "fennl:recipe-sort";

function savedSort(): SortBy {
  try {
    const saved = localStorage.getItem(SORT_KEY);
    return isSortBy(saved) ? saved : "title";
  } catch {
    return "title";
  }
}

const sorted = sortRecipes;

/** No search words: one value, so cards aren't drawn again for a new empty list (U34). */
const NO_TERMS: string[] = [];

/**
 * A recipe's card in the list. Drawn again only when something it shows changes (U34): adding
 * the next recipes to a long list draws just those.
 */
const RecipeCard = memo(function RecipeCard({
  recipe,
  letter,
  selecting,
  selected,
  onSelect,
  terms,
  hit,
  onRest,
}: {
  recipe: RecipeSummary;
  /** Its letter when it's the first of its letter in A to Z order (U43: the letters jump to it). */
  letter: string | undefined;
  selecting: boolean;
  selected: boolean;
  onSelect: (id: string, selected: boolean) => void;
  /** What's being searched for, to mark in the card (phase C8). */
  terms: string[];
  /** Where the search found it, when not in the title. */
  hit: SearchHit | undefined;
  /** The pointer rested on it (U34): its cover is fetched next. */
  onRest: (hash: string) => void;
}) {
  const titleId = `card-title-${recipe.id}`;
  // A pause, not a pass: the pointer stays a moment before the cover is asked for (U34).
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
  const body = (
    <CardFace
      recipe={recipe}
      terms={terms}
      hit={hit}
      titleId={titleId}
      tag={recipe.draft ? "Draft" : undefined}
    />
  );
  // Choosing recipes to file (phase C7): the card becomes a checkbox.
  if (selecting) {
    return (
      <li data-recipe-id={recipe.id} data-letter={letter}>
        <label className={`${styles.card} ${selected ? styles.cardSelected : ""}`}>
          <input
            type="checkbox"
            className={styles.cardCheck}
            checked={selected}
            aria-labelledby={titleId}
            onChange={(e) => onSelect(recipe.id, e.target.checked)}
          />
          {body}
        </label>
      </li>
    );
  }
  // A new recipe still a draft opens in the editor (U27 part 3).
  return (
    <li data-recipe-id={recipe.id} data-letter={letter}>
      <Link
        href={recipe.draft ? `/recipes/${recipe.id}/edit` : `/recipes/${recipe.id}`}
        className={styles.card}
        onPointerEnter={rest}
        onPointerLeave={leave}
      >
        {body}
      </Link>
    </li>
  );
});

function EmptyState({
  disabled,
  onAdd,
  onSamples,
  addingSamples,
  drafts,
}: {
  disabled: boolean;
  onAdd: () => void;
  onSamples: () => void;
  addingSamples: boolean;
  /** Drafts waiting (U27 part 3): with no recipes, the way to them (a phone has no left panel). */
  drafts: number;
}) {
  // Even with no recipes, text left in Trash can fill the plan (phase C11).
  const usage = useUsage();
  const blocked = useAddBlocked();
  return (
    <section className={styles.empty} aria-labelledby="empty-title">
      <div className={styles.ghosts} aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} className={styles.ghost} />
        ))}
      </div>
      <div className={styles.emptyText}>
        <h2 id="empty-title">Your recipe box is empty, for now</h2>
        <p>Write down a family favorite, or bring in recipes you already have.</p>
        {blocked && usage ? (
          <p className={styles.hint}>
            {addBlockedText(blocked, usage)} {RECIPES_STAY}
          </p>
        ) : null}
        <div className={styles.buttons}>
          <button
            type="button"
            className={styles.primary}
            onClick={onAdd}
            disabled={disabled || blocked !== null}
          >
            <LaptopIcon path={LAPTOP_ICONS.plus} />
            Add recipe
          </button>
          <Link href="/import" className={styles.secondary}>
            <LaptopIcon path={LAPTOP_ICONS.import} />
            Import
          </Link>
          {drafts > 0 ? (
            <Link href="/drafts" className={styles.secondary}>
              <LaptopIcon path={LAPTOP_ICONS.pen} />
              Drafts {drafts}
            </Link>
          ) : null}
        </div>
        <button
          type="button"
          className={styles.textButton}
          onClick={onSamples}
          disabled={disabled || addingSamples || blocked !== null}
        >
          {addingSamples
            ? "Adding sample recipes…"
            : `Or add ${SAMPLE_COUNT} sample recipes to try`}
        </button>
      </div>
    </section>
  );
}

/**
 * Recipes drawn at a time: more are added as the list nears its end (U34, owner's choice
 * 2026-12-01: no "Show more" button), so a big recipe box stays quick.
 */
const PAGE = 100;

/**
 * The letters down the list's side (U43) show in A to Z order once the list is this long: a
 * shorter one is seen at a glance.
 */
const LETTERS_FROM = 20;

/** How far below the window's top a jumped-to recipe starts: under a phone's top bar. */
function topClear(): number {
  const bar = document.querySelector<HTMLElement>("[data-top-bar]");
  const bottom =
    bar && getComputedStyle(bar).display !== "none" ? bar.getBoundingClientRect().bottom : 0;
  return Math.max(0, bottom) + 12;
}

/** Recipes drawn in the list's first frame (2026-12-14): more than a screenful, on any screen. */
const FIRST_DRAWN = 24;

/** How long the pointer rests on a recipe before its cover is fetched (U34). */
const REST_MS = 120;

/** Where the list was (U34), kept in its history entry so Back returns to it. */
interface ListPlace {
  /** The address's query it was for. */
  key: string;
  limit: number;
  y: number;
}

/** The place kept in this history entry, if it's for this list. */
function keptPlace(): ListPlace | null {
  const kept = (window.history.state as { listPlace?: ListPlace } | null)?.listPlace;
  return kept && kept.key === window.location.search ? kept : null;
}

/**
 * A heading that wraps onto two lines is as wide as its longest line, not the whole row, so
 * what follows it (the ✕ and the count) sits beside the words rather than at the far edge.
 * Measured again when the row changes size or the fonts arrive.
 */
function useFitToLines(ref: RefObject<HTMLElement | null>, text: string) {
  useLayoutEffect(() => {
    const heading = ref.current;
    const row = heading?.parentElement?.parentElement;
    if (!heading || !row) return;
    const fit = () => {
      heading.style.width = "";
      const range = document.createRange();
      // The words alone: a saved search's name is a button inside the heading (U21), whose
      // own box would be as wide as the row.
      range.selectNodeContents(heading.querySelector("button") ?? heading);
      const lines = [...range.getClientRects()];
      if (new Set(lines.map((line) => Math.round(line.top))).size < 2) return;
      const left = heading.getBoundingClientRect().left;
      const right = Math.max(...lines.map((line) => line.right));
      heading.style.width = `${Math.ceil(right - left) + 1}px`;
    };
    fit();
    void document.fonts?.ready.then(fit);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(row);
    return () => observer.disconnect();
  }, [ref, text]);
}

export function RecipesPage() {
  const status = useSyncStatus();
  const library = useLibrary();
  const { recipes, tree, query, filters, search, counts } = library;
  const editable = canEdit(status);
  // A phone has no left panel: the recipe box is at the top of the list instead (U17).
  const wide = useWide();
  // Over a plan limit (phase C11), "Add recipe" says why instead of opening the editor.
  const addBlocked = useAddBlocked();
  const limitNote = useRef<HTMLParagraphElement>(null);
  const add = () => {
    if (!addBlocked) {
      navigate(`/recipes/${crypto.randomUUID()}/edit?new`);
      return;
    }
    limitNote.current?.focus();
    // The admin console sees what the person tried (phase U15).
    reportRefused(addBlocked, "recipe");
  };
  const [sortBy, setSortBy] = useState<SortBy>(savedSort);
  const [panelOpen, setPanelOpen] = useState(false);
  // The filter chips (U40, owner's choices 2026-12-04): Filters opens and closes them, filters
  // set or not; Select closes them. `barLeaving` while they slide back into Filters.
  const [barOpen, setBarOpen] = useState(false);
  const [barLeaving, setBarLeaving] = useState(false);
  const barId = useId();
  // Coming back (Back) to where the list was: as many recipes drawn, scrolled to the same place.
  const [place] = useState(keptPlace);
  const [limit, setLimit] = useState(() => Math.max(PAGE, place?.limit ?? PAGE));
  const [addingSamples, setAddingSamples] = useState(false);
  const [surprise, setSurprise] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  // How many drafts there are, for a phone's ⋯ (U27 part 3).
  const drafts = useDrafts()?.length ?? 0;
  // A recipe just moved to Trash from its page can be put back from here (phase C9).
  const { done, failed, run, undo } = useUndoable(recentlyTrashed);
  useEffect(forgetTrashed, []);

  // A new search or list starts at the top, with no suggestion left over from the last one.
  const [seen, setSeen] = useState({ query, filters });
  if (seen.query !== query || seen.filters !== filters) {
    setSeen({ query, filters });
    setLimit(PAGE);
    setSurprise(null);
  }

  // Typing on the list goes straight into the search box (U17), unless it's typed into
  // something else. "/" is the frame's: it moves to the search box from any page.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key.length !== 1 || event.key === " " || event.key === "/") return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
      ) {
        return;
      }
      // Not while a dialog or a menu (the list's ⋯) is open: the letter is for that.
      if (document.querySelector("dialog[open], [data-popup-open]")) return;
      const box = [...document.querySelectorAll<HTMLElement>("[data-type-to-search]")].find(
        (el) => el.getClientRects().length > 0,
      );
      if (!box) return;
      event.preventDefault();
      typeIntoSearch(event.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const chooseSort = (value: SortBy) => {
    setSortBy(value);
    try {
      localStorage.setItem(SORT_KEY, value);
    } catch {
      // Not kept; the choice lasts while the page is open.
    }
  };

  /** Filters chosen here (Filters, the title's ✕) replace the address, as typing does. */
  const changeFilters = (next: RecipeFilters) => library.show(query, next, { replace: true });

  const addSamples = async () => {
    setAddingSamples(true);
    for (const change of sampleRecipeChanges()) {
      if (!(await save(change))) break;
    }
    setAddingSamples(false);
  };

  const list = recipes ?? [];
  const searching = query.trim() !== "";
  const found = applyFilters(list, filters, library.ingredients, today());
  const narrowed = found.recipes;
  let shown: RecipeSummary[];
  if (!searching) shown = sorted(narrowed, sortBy);
  else if (!search) shown = [];
  else {
    // Recipes with every word in the title first, then the rest; each in the chosen order.
    const inSearch = new Set(search.ids);
    const inTitle = new Set(search.titleIds);
    const hits = narrowed.filter((recipe) => inSearch.has(recipe.id));
    shown = [
      ...sorted(
        hits.filter((recipe) => inTitle.has(recipe.id)),
        sortBy,
      ),
      ...sorted(
        hits.filter((recipe) => !inTitle.has(recipe.id)),
        sortBy,
      ),
    ];
  }
  const filtering = activeFilterCount(filters);
  const narrowing = searching || filtering > 0;
  // New recipes still drafts (U27 part 3) are shown, but can't be picked, printed or offered
  // by Surprise me until Done adds them to the recipe box.
  const recipesShown = shown.some((recipe) => recipe.draft)
    ? shown.filter((recipe) => !recipe.draft)
    : shown;
  const cards = selecting ? recipesShown : shown;
  // The count says only the recipes: new recipes still drafts are shown with their Draft tag but
  // not counted (owner's choices 2026-12-06), as Select and the left panel don't count them.

  // The endless list (U34): the next recipes are drawn once the end is within a screen and a
  // half, below what's on screen, so nothing there moves.
  const listRef = useRef<HTMLUListElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const hasMore = cards.length > limit;
  // The first screenful first (2026-12-14): the rest a frame later, so a slow phone shows the
  // list sooner. Not when coming back to a place (Back), which needs them all at once.
  const [firstDraw, setFirstDraw] = useState(() => !place);
  const listShown = recipes !== null;
  useEffect(() => {
    if (!firstDraw || !listShown) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setFirstDraw(false));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [firstDraw, listShown]);
  const drawn = firstDraw ? Math.min(limit, FIRST_DRAWN) : limit;
  useEffect(() => {
    const more = moreRef.current;
    if (!hasMore || !more || typeof IntersectionObserver === "undefined") return;
    // Made again for each page drawn, so a list still short of the screen keeps growing.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLimit((n) => n + PAGE);
      },
      { rootMargin: "0px 0px 150% 0px" },
    );
    observer.observe(more);
    return () => observer.disconnect();
  }, [hasMore, limit, firstDraw]);

  // The list's place, kept as the page is left for another.
  const placeLimit = useRef(limit);
  useEffect(() => {
    placeLimit.current = limit;
  }, [limit]);
  useEffect(
    () =>
      onBeforeLeaving(() => {
        const listPlace: ListPlace = {
          key: window.location.search,
          limit: placeLimit.current,
          y: window.scrollY,
        };
        const state = (window.history.state as Record<string, unknown> | null) ?? {};
        window.history.replaceState({ ...state, listPlace }, "");
      }),
    [],
  );
  // Scrolled back once the recipes it was showing are drawn.
  const restoring = useRef(place !== null);
  useLayoutEffect(() => {
    if (!restoring.current || !place || recipes === null) return;
    restoring.current = false;
    window.scrollTo(0, place.y);
  }, [place, recipes]);

  // Covers fetched before they're opened (U34): those near the screen first; on a computer the
  // rest of the list too.
  const computer = usePointer();
  const preloadSoon = useCoverPreload(listRef, cards, Math.min(limit, cards.length), computer);

  // Cards or the list (U43): this device's choice at its size, else the account's default.
  const [view, chooseView] = useListView();
  const todayDay = today();
  // The letters down the list's side (U43), in A to Z order only: where each letter starts.
  const lettered = sortBy === "title" && !searching && cards.length >= LETTERS_FROM;
  const letterStarts = new Map<string, number>();
  const cardLetters: (string | undefined)[] = [];
  if (lettered) {
    cards.forEach((recipe, i) => {
      const letter = titleLetter(recipe.title);
      if (!letterStarts.has(letter)) {
        letterStarts.set(letter, i);
        cardLetters[i] = letter;
      }
    });
  }
  const [currentLetter, setCurrentLetter] = useState<string | null>(null);
  const [jumpTo, setJumpTo] = useState<string | null>(null);
  const jumped = useRef<{ letter: string; y: number } | null>(null);
  const jump = (letter: string) => {
    const start = letterStarts.get(letter);
    if (start === undefined) return;
    // Drawn far enough to show it, then scrolled to once drawn.
    if (start >= limit) setLimit(start + PAGE);
    setJumpTo(letter);
  };
  useLayoutEffect(() => {
    if (!jumpTo) return;
    const item = listRef.current?.querySelector<HTMLElement>(`li[data-letter="${jumpTo}"]`);
    if (!item) return;
    setJumpTo(null);
    window.scrollTo({ top: item.getBoundingClientRect().top + window.scrollY - topClear() });
    setCurrentLetter(jumpTo);
    // The letter jumped to stays marked until the list is scrolled on (its row of cards may
    // start with another letter, and the end of the list can't always reach the top).
    jumped.current = { letter: jumpTo, y: window.scrollY };
    item.querySelector<HTMLElement>("a, input")?.focus({ preventScroll: true });
  }, [jumpTo, limit]);
  // The letter of the recipes at the top of the window, marked as the list scrolls.
  const lettersOn = lettered;
  const cardsRef = useRef(cards);
  useEffect(() => {
    cardsRef.current = cards;
  });
  useEffect(() => {
    if (!lettersOn) return;
    let frame = 0;
    const find = () => {
      frame = 0;
      const kept = jumped.current;
      if (kept && Math.abs(window.scrollY - kept.y) < 4) {
        setCurrentLetter(kept.letter);
        return;
      }
      jumped.current = null;
      const items = listRef.current?.children;
      if (!items || items.length === 0) return;
      // A recipe only peeking out under the top doesn't count.
      const clear = topClear() + 16;
      // The first recipe whose bottom is below the window's top (they're in order down the page).
      let lo = 0;
      let hi = items.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((items[mid] as HTMLElement).getBoundingClientRect().bottom > clear) hi = mid;
        else lo = mid + 1;
      }
      const recipe = cardsRef.current[lo];
      if (recipe) setCurrentLetter(titleLetter(recipe.title));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(find);
    };
    find();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [lettersOn, view]);

  // The person's columns on a larger screen (U43 part 2), as many as fit the list's width (the
  // title is never squeezed; columns are left off from the right-hand end).
  const [accountColumns, chooseColumns] = useListColumns();
  // Added by only in a family (G1 part 2): kept with the account, shown while it means something.
  const columnChoice = useMemo(
    () =>
      library.shared
        ? accountColumns
        : { ...accountColumns, columns: accountColumns.columns.filter((c) => c !== "by") },
    [accountColumns, library.shared],
  );
  const [listWidth, setListWidth] = useState(0);
  // The fonts of a row's title and values, to measure the list's longest title and source with.
  const [textFonts, setTextFonts] = useState({ title: "", value: "" });
  const rowsShown = wide && view === "list";
  // Watched whenever the list's element is a new one (a reload, switching views), measured before
  // the browser paints, so the columns never change after the rows first show.
  const measured = useRef<{ el: Element; observer: ResizeObserver | null } | null>(null);
  useLayoutEffect(() => {
    const rows = rowsShown ? listRef.current : null;
    if (measured.current?.el === rows) return;
    measured.current?.observer?.disconnect();
    measured.current = null;
    if (!rows) return;
    const measure = () => {
      setListWidth(rows.getBoundingClientRect().width);
      setTextFonts((before) => {
        const now = {
          title: fontOf(rows.querySelector("[id^='row-title-']")),
          value: fontOf(rows.querySelector("[data-col]")),
        };
        return now.title === before.title && now.value === before.value ? before : now;
      });
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(rows);
    measured.current = { el: rows, observer };
  });
  useEffect(() => () => measured.current?.observer?.disconnect(), []);
  const remPx =
    typeof window === "undefined"
      ? 16
      : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  // The photo (3.25rem), the row's sides (1.5rem) and the gap after the photo; with the tick boxes,
  // their column and gap too.
  // Until the list has a width (its first moment on screen) every chosen column is kept.
  const columnsShown =
    listWidth > 0
      ? fitColumns(columnChoice.columns, listWidth, remPx, {
          fixedRem: 5.75 + (selecting ? 2.5 : 0),
          gapRem: 1,
          titleRem: 14,
        })
      : columnChoice.columns;
  const noRoom = columnChoice.columns.filter((column) => !columnsShown.includes(column));
  // The source column grows into spare room, up to the longest source the list holds (U43 part 3);
  // worked out from every recipe the list shows, not only those drawn so far, so it never changes
  // as the list is scrolled.
  const sourceShown = rowsShown && columnsShown.includes("source");
  const longest = useMemo(
    () =>
      sourceShown && textFonts.value
        ? {
            titleRem:
              widestText(
                cards.map((r) => r.title),
                textFonts.title,
              ) / remPx,
            sourceRem:
              (widestText(cards.map(sourceText), textFonts.value) +
                textWidth(" ↗", textFonts.value) +
                2) /
              remPx,
          }
        : null,
    [sourceShown, cards, textFonts, remPx],
  );
  const widths = columnWidths(
    columnsShown,
    listWidth,
    remPx,
    { fixedRem: 5.75 + (selecting ? 2.5 : 0), gapRem: 1, titleRem: 14 },
    longest ?? { titleRem: 0, sourceRem: 0 },
  );
  const rowCols = columnsShown.map((column) => `${widths[column]}rem`).join(" ");
  // A right-click on a row (U43 part 2): its column's menu at the pointer.
  const [columnMenu, setColumnMenu] = useState<{
    x: number;
    y: number;
    column: ListColumn | null;
    cell: HTMLElement | null;
    from: HTMLElement | null;
    /** The row's recipe, for Edit source… (U43 part 3). */
    recipeId: string | null;
  } | null>(null);
  // A value clicked to change it (U43 part 3): its small box.
  const [rowEdit, setRowEdit] = useState<RowEdit | null>(null);
  const editRow = useCallback(
    (recipeId: string, column: RowEditColumn, anchor: HTMLElement) =>
      setRowEdit((open) =>
        open?.recipeId === recipeId && open.column === column ? null : { recipeId, column, anchor },
      ),
    [setRowEdit],
  );
  const closeRowEdit = useCallback(() => setRowEdit(null), [setRowEdit]);
  const [panelShown, setPanelShown] = useState(false);
  const closePanel = useCallback(() => setPanelShown(false), [setPanelShown]);
  const saveColumns = (next: ListColumns) => void chooseColumns(next);
  const closeColumnMenu = useCallback((refocus: boolean) => {
    setColumnMenu((open) => {
      open?.cell?.classList.remove(rowStyles.marked ?? "");
      if (refocus) open?.from?.focus();
      return null;
    });
  }, []);
  const openColumnMenu = (target: Element, x: number, y: number, pointer: boolean) => {
    const row = target.closest<HTMLElement>("li[data-recipe-id]");
    if (!row) return false;
    // The title's link is stretched over the row: the value under the pointer is beneath it.
    const cell =
      target.closest<HTMLElement>("[data-col]") ??
      (pointer
        ? (document
            .elementsFromPoint(x, y)
            .find((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.col) ?? null)
        : null);
    const column = (cell?.dataset.col as ListColumn | undefined) ?? null;
    columnMenu?.cell?.classList.remove(rowStyles.marked ?? "");
    if (cell && rowStyles.marked) cell.classList.add(rowStyles.marked);
    setColumnMenu({
      x,
      y,
      column,
      cell,
      from: (document.activeElement as HTMLElement | null) ?? null,
      recipeId: row.dataset.recipeId ?? null,
    });
    return true;
  };
  // "Surprise me" (phase C13c): a recipe from what the list shows; gone if the list moves on.
  const surpriseRecipe = recipesShown.find((recipe) => recipe.id === surprise) ?? null;
  const chosen = recipesShown
    .filter((recipe) => selected.has(recipe.id))
    .map((recipe) => recipe.id);
  // The same function every time, so a card that didn't change isn't drawn again (U34).
  const select = useCallback(
    (id: string, on: boolean) =>
      setSelected((before) => {
        const next = new Set(before);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      }),
    [],
  );
  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  // Printing several at once (phase F6), coming back to the list as it was.
  const print = (ids: string[]) => printRecipes(ids, `/${window.location.search}`);
  // Choosing recipes (U31): Select's options act on those ticked among the recipes shown.
  const selection: Selection = {
    chosen,
    total: recipesShown.length,
    selectAll: () => setSelected(new Set(recipesShown.map((recipe) => recipe.id))),
    selectNone: () => setSelected(new Set()),
    print: () => print(chosen),
    run,
    tree,
    editable,
    close: stopSelecting,
  };
  // Escape puts the tick boxes away (a menu or list open over the page closes first).
  useEffect(() => {
    if (!selecting) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector("dialog[open], [data-popup-open]")) return;
      setSelecting(false);
      setSelected(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting]);

  const busy = (searching && !search) || found.pending;
  // On a phone the Filters panel also holds the quick lists, so all but the category count.
  const phoneOn = filtering - (filters.category !== "" ? 1 : 0);
  // On a phone a category on its own isn't offered as a search to save: the row of categories
  // is one tap away already, and the button would sit alone between the header and the cards.
  const phoneNarrowing = searching || phoneOn > 0;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleRowRef = useRef<HTMLDivElement>(null);
  const saved = useSavedSearchControls({
    query,
    filters,
    narrowing,
    offerSave: wide ? narrowing : phoneNarrowing,
    currentText: filtersToParams(query, filters, (key) => tree?.byKey.get(key)?.path).toString(),
    headingRef: titleRef,
    rowRef: titleRowRef,
  });

  // What the header says (U17, U20): what's shown (a saved search's name, a category, or All
  // recipes), and under it how many recipes and what narrows them.
  const picked = pickedList(filters);
  const address = useSearchString();
  const nameOf = (key: string) => tree?.byKey.get(key)?.name ?? addressCategoryName(address, key);
  const listName = listTitle(filters, nameOf);
  const title = saved.shown?.name ?? listName;
  useFitToLines(titleRef, `${title}|${saved.naming}`);
  // An address naming a category that no longer exists (an old bookmark, or one renamed).
  const gone =
    !!tree && picked.kind === "category" && picked.key !== UNFILED && !tree.byKey.has(picked.key);
  const everything = picked.kind === "all" && !narrowing;
  // Categories in the line are said with what they're in ("Also in Dessert › Cakes").
  const pathOf = (key: string) => tree?.byKey.get(key)?.path ?? addressCategoryName(address, key);
  // While the chips are out the line is just the count (U22, U40): they say what narrows the
  // list. While they're put away it says so in words, on one line on a computer.
  const barShown = wide && list.length > 0 && barOpen;
  const closeBar = () => {
    if (!barOpen) return;
    setBarOpen(false);
    setBarLeaving(true);
  };
  const parts = barShown ? [] : countLineParts(query, filters, pathOf, saved.savedShape);
  // Filters' badge: what the filter bar shows (U22), everything set beyond the category, the
  // quick searches' tick lines included (until U22 it left those out, as the left panel shows
  // them).
  const moreOn = activeFilterCount({ ...filters, category: "" });
  const outside =
    searching && !busy && counts ? outsideCount(filters, counts.all, recipesShown.length) : 0;

  // What else the line under the heading says, after the count. With nothing matching it says
  // just "0 recipes" and what narrows the list (U21: no "No recipes found.", and no note of
  // recipes a time or servings filter leaves out for not saying).
  const extra: ReactNode = gone ? (
    <>There&rsquo;s no category called &ldquo;{listName}&rdquo; now.</>
  ) : outside > 0 ? (
    <>
      {outside} more {outside === 1 ? "matches" : "match"}{" "}
      {filters.category === UNFILED ? (
        "in categories"
      ) : (
        <>
          outside {/* A very long name is shortened here; the heading says it in full. */}
          <span className={listStyles.outsideName} title={listName}>
            {listName}
          </span>
        </>
      )}
      .{" "}
      <button
        type="button"
        className={listStyles.inlineLink}
        onClick={() => library.show(query, pickAll(filters))}
      >
        Search all recipes
      </button>
    </>
  ) : null;

  // The order: under the title on a computer, beside it on a phone, where its names are short.
  const sortChoice = (
    <span className={listStyles.sortChip}>
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M7 5v14M4 16l3 3 3-3M13 7h7M13 12h5M13 17h3" />
      </svg>
      <select
        aria-label="Sort by"
        value={sortBy}
        // Owner's choices 2026-12-04: filled like ⋯ while its list is open, and no keyboard ring
        // left on it once the order was chosen with the mouse or a finger (a key brings it back).
        onPointerDown={(e) => {
          e.currentTarget.dataset.pointer = "";
          e.currentTarget.dataset.open = "";
        }}
        onKeyDown={(e) => {
          delete e.currentTarget.dataset.pointer;
        }}
        onChange={(e) => {
          delete e.currentTarget.dataset.open;
          chooseSort(e.target.value as SortBy);
        }}
        onBlur={(e) => {
          delete e.currentTarget.dataset.open;
        }}
      >
        {SORTS.map((s) => (
          <option key={s.value} value={s.value}>
            {/* The short names everywhere since U43: the cards or list switch shares the bar. */}
            {s.short}
          </option>
        ))}
      </select>
    </span>
  );

  return (
    <>
      {/* On a phone the search box and categories are on the page (the left panel is a
          computer's). */}
      {list.length > 0 && !wide ? (
        <PhoneLibrary filtersOn={phoneOn} onFilters={() => setPanelOpen(true)} />
      ) : null}

      <header className={listStyles.head}>
        {/* The line above the heading keeps its space on a computer, so nothing below moves
            between lists (U20): the greeting on All recipes with nothing on, QUICK SEARCH when
            the list is exactly a saved search, else nothing. */}
        {wide ? (
          <div className={listStyles.above} data-list-above="">
            {saved.shown && saved.exact ? (
              <p className={listStyles.kind}>
                <SearchIcon size={14} />
                Quick search
              </p>
            ) : everything && !saved.shown ? (
              <p className="hand-note">{greetingFor(new Date())}</p>
            ) : null}
          </div>
        ) : null}
        <div
          ref={titleRowRef}
          className={`${listStyles.titleRow} ${saved.naming ? listStyles.namingRow : ""}`}
          style={saved.rowHeight ? { minHeight: saved.rowHeight } : undefined}
        >
          <div
            className={`${listStyles.what} ${title.length > 18 ? listStyles.longName : ""}`}
            data-list-heading=""
          >
            {/* The name, then its pencil and ✕ kept together after its last line; or, while
                naming a saved search, the box for its name in the same place. */}
            <div className={`${listStyles.nameRow} ${saved.naming ? listStyles.naming : ""}`}>
              {saved.naming ? (
                saved.nameBox
              ) : (
                <>
                  <h1 ref={titleRef} tabIndex={-1} className={listStyles.title}>
                    {saved.titleContent ?? title}
                  </h1>
                  {saved.shown || picked.kind !== "all" ? (
                    <span className={listStyles.after}>
                      {/* A changed saved search can be saved (U21): in words, not colour. */}
                      {saved.edited ? <span className={listStyles.edited}>Edited</span> : null}
                      {saved.pencil}
                      {saved.shown ? (
                        <button
                          type="button"
                          className={listStyles.unpick}
                          aria-label="Close this search"
                          title="Close this search"
                          onClick={() => {
                            library.setChosenSearch("");
                            library.show("", ALL_RECIPES);
                          }}
                        >
                          <RemoveIcon />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={listStyles.unpick}
                          aria-label="Show all categories"
                          title="Show all categories"
                          onClick={() => library.show(query, pickAll(filters))}
                        >
                          <RemoveIcon />
                        </button>
                      )}
                    </span>
                  ) : null}
                </>
              )}
            </div>
          </div>
          {list.length > 0 ? (
            <div className={listStyles.headActions} data-head-actions="">
              {list.length > 1 && !wide ? sortChoice : null}
              {!wide ? <ViewSwitch view={view} onChange={chooseView} /> : null}
              <button
                type="button"
                className={`${styles.primary} ${listStyles.add}`}
                onClick={add}
                disabled={!editable}
                aria-disabled={addBlocked ? true : undefined}
                aria-describedby={addBlocked ? "add-blocked" : undefined}
              >
                <span aria-hidden="true">+</span>
                <span className={listStyles.addText}>Add recipe</span>
              </button>
              <ListMenu
                onSurprise={() => setSurprise(pickSurprise(recipesShown, surprise)?.id ?? null)}
                canSurprise={recipesShown.length > 0}
                shown={busy ? null : recipesShown.length}
                trash={!wide}
                drafts={drafts}
                onColumns={rowsShown ? () => setPanelShown((open) => !open) : undefined}
              />
            </div>
          ) : null}
        </div>

        {list.length > 0 ? (
          <div
            className={`${listStyles.bar} ${barShown ? listStyles.barChipsOut : ""} ${selecting ? listStyles.barSelecting : ""}`}
            data-list-bar=""
          >
            {selecting && !wide ? <SelectActions selection={selection} compact /> : null}
            <p className={`${listStyles.hint} ${selecting && !wide ? listStyles.hintHidden : ""}`}>
              {/* How many recipes and what narrows them (U20), said aloud in full as it
                  changes. */}
              <span
                className={wide && !selecting ? listStyles.countLine : undefined}
                aria-live="polite"
                aria-atomic="true"
                title={
                  wide && parts.length > 0
                    ? [recipesText(recipesShown.length), ...parts.map((part) => part.text)].join(
                        " · ",
                      )
                    : undefined
                }
              >
                {selecting && wide && !busy ? (
                  <strong className={listStyles.countWord}>
                    {chosen.length} of {recipesShown.length} selected
                  </strong>
                ) : busy ? (
                  "Searching…"
                ) : (
                  <>
                    <strong className={listStyles.countWord}>
                      {recipesText(recipesShown.length)}
                    </strong>
                    {parts.map((part, i) => (
                      <span key={i}>
                        {" · "}
                        {part.added ? (
                          <span className={listStyles.added}>
                            <span aria-hidden="true">+ </span>
                            {part.text}
                            <span className="visually-hidden"> (added)</span>
                          </span>
                        ) : (
                          part.text
                        )}
                      </span>
                    ))}
                    {everything && wide && !saved.shown && !barShown ? (
                      <> · pick a category on the left, or just start typing to search</>
                    ) : null}
                  </>
                )}
              </span>
              {extra ? (
                <>
                  {busy ? " " : ". "}
                  {extra}
                </>
              ) : null}
              {/* What went wrong naming or updating a saved search, after the count. */}
              {saved.problem ? (
                <>
                  {busy || extra ? " " : ". "}
                  <span id={saved.problemId} className={listStyles.problem} role="alert">
                    {saved.problem}
                  </span>
                </>
              ) : null}
            </p>
            {/* On a computer the last change's Undo sits in this line (U36), so it never pushes
                the recipes down. */}
            {wide && !barShown ? (
              <UndoBar
                done={done}
                failed={failed}
                onUndo={() => void undo()}
                disabled={!editable}
                inline
              />
            ) : null}
            <div className={`${listStyles.tools} ${barShown ? listStyles.toolsChipsOut : ""}`}>
              {wide ? (
                // On a computer Select's options open to its left, so Select never moves (U36);
                // the filter chips open between it and Filters, Select moving aside (U40).
                // "Save as quick search" steps aside while choosing (owner's choice 2026-12-04).
                <div className={listStyles.toolsLead}>
                  {selecting ? (
                    <SelectActions selection={selection} />
                  ) : saved.buttons ? (
                    <>
                      {saved.buttons}
                      {/* And between Save as quick search and Select (owner's choice
                          2026-12-05). */}
                      <span className={listStyles.toolDivider} aria-hidden="true" data-divider="" />
                    </>
                  ) : null}
                  <SelectButton
                    selecting={selecting}
                    onClick={() => {
                      if (selecting) stopSelecting();
                      else {
                        closeBar();
                        setSelecting(true);
                      }
                    }}
                  />
                  {/* Thin lines between the bar's three jobs: choosing recipes | filtering |
                      the order (owner's choice 2026-12-05). */}
                  <span className={listStyles.toolDivider} aria-hidden="true" data-divider="" />
                  {barOpen || barLeaving ? (
                    <FilterBar
                      key={barOpen ? "open" : "leaving"}
                      id={barId}
                      filters={filters}
                      tree={tree}
                      pathOf={pathOf}
                      saved={
                        saved.shown && !saved.exact ? (saved.savedShape?.filters ?? null) : null
                      }
                      context={`${title}|${saved.naming}|${saved.edited}|${!!saved.buttons}|${list.length > 1}`}
                      leaving={!barOpen}
                      onLeft={() => setBarLeaving(false)}
                      onChange={changeFilters}
                    />
                  ) : null}
                </div>
              ) : (
                // A phone's Select sits at the end of this line; while choosing, the line holds
                // the choosing options instead, Close among them.
                <>
                  {saved.buttons}
                  {!selecting ? (
                    <SelectButton selecting={selecting} onClick={() => setSelecting(true)} />
                  ) : null}
                </>
              )}
              {wide ? (
                <button
                  type="button"
                  className={listStyles.tool}
                  aria-expanded={barShown}
                  aria-controls={barShown ? barId : undefined}
                  onClick={() => {
                    // Filters opens and closes the chips (U40); while choosing, it ends choosing
                    // and opens them.
                    if (selecting) stopSelecting();
                    if (barOpen) closeBar();
                    else setBarOpen(true);
                  }}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
                    <circle cx="16" cy="7" r="2" />
                    <circle cx="10" cy="17" r="2" />
                  </svg>
                  Filters
                  {moreOn > 0 ? (
                    <span className={listStyles.count}>
                      {moreOn}
                      <span className="visually-hidden"> on</span>
                    </span>
                  ) : null}
                </button>
              ) : null}
              {list.length > 1 && wide ? (
                <>
                  <span className={listStyles.toolDivider} aria-hidden="true" data-divider="" />
                  {sortChoice}
                </>
              ) : null}
              {/* Cards or the list, at the end of the bar after the sort (owner's choice
                  2026-12-04), with the order: the bar's third job. */}
              {wide ? <ViewSwitch view={view} onChange={chooseView} /> : null}
            </div>
          </div>
        ) : null}
        {saved.status}
      </header>

      {/* Right under the filters, where the list starts, so it is seen on a phone too. */}
      <div aria-live="polite">
        {surpriseRecipe ? (
          <section className={styles.surprise} aria-label="A suggestion">
            {surpriseRecipe.cover ? (
              <PhotoImage
                hash={surpriseRecipe.cover.hash}
                size="thumb"
                width={surpriseRecipe.cover.width}
                height={surpriseRecipe.cover.height}
                alt=""
                className={styles.coverPhoto}
              />
            ) : (
              <span className={styles.cover} aria-hidden="true">
                {surpriseRecipe.title.trim().charAt(0).toUpperCase()}
              </span>
            )}
            <div className={styles.surpriseBody}>
              <p className={styles.hint}>How about…</p>
              <p className={styles.surpriseTitle}>{surpriseRecipe.title}</p>
              {surpriseRecipe.totalMinutes !== null ? (
                <p className={styles.hint}>{minutesText(surpriseRecipe.totalMinutes)}</p>
              ) : null}
            </div>
            <div className={styles.surpriseActions}>
              <Link href={`/recipes/${surpriseRecipe.id}`} className={styles.primary}>
                Open
                <LaptopIcon path={LAPTOP_ICONS.arrow} />
              </Link>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => setSurprise(pickSurprise(recipesShown, surprise)?.id ?? null)}
              >
                <LaptopIcon path={LAPTOP_ICONS.shuffle} />
                Another one
              </button>
              <button type="button" className={styles.textButton} onClick={() => setSurprise(null)}>
                Not now
              </button>
            </div>
          </section>
        ) : null}
      </div>

      {list.length > 0 && !wide ? (
        <FiltersPanel
          open={panelOpen}
          onClose={() => setPanelOpen(false)}
          filters={filters}
          tree={tree}
          shown={busy ? null : recipesShown.length}
          onChange={changeFilters}
        />
      ) : null}

      {list.length > 0 ? <UsageNote id="add-blocked" ref={limitNote} /> : null}

      {/* On a computer it sits in the count line, which is only there while the list has
          recipes; with none (the last one just moved to Trash) it stays here. */}
      {wide && list.length > 0 ? null : (
        <UndoBar done={done} failed={failed} onUndo={() => void undo()} disabled={!editable} />
      )}

      {recipes === null ? (
        <ListPlaceholder view={view} wide={wide} lettered={sortBy === "title" && !searching} />
      ) : list.length > 0 ? (
        <section
          id="recipe-results"
          tabIndex={-1}
          className={listStyles.results}
          aria-labelledby="list-title"
        >
          <h2 id="list-title" className="visually-hidden">
            {recipesText(recipesShown.length)}
          </h2>
          <div
            className={
              lettered
                ? `${rowStyles.withLetters} ${wide ? "" : rowStyles.lettersRight}`
                : undefined
            }
          >
            {lettered ? (
              <ListLetters
                have={new Set(letterStarts.keys())}
                current={currentLetter}
                onJump={jump}
                pinned={wide}
              />
            ) : null}
            {view === "list" ? (
              <ul
                ref={listRef}
                className={`${rowStyles.rows} ${wide ? rowStyles.wide : ""}`}
                data-selecting={selecting ? "" : undefined}
                data-view="list"
                style={wide ? ({ "--row-cols": rowCols } as CSSProperties) : undefined}
                // Columns are changed from a right-click on a value (U43 part 2), or from the
                // keyboard's menu key (or Shift F10) on a row.
                onContextMenu={(event) => {
                  if (!wide) return;
                  if (openColumnMenu(event.target as Element, event.clientX, event.clientY, true)) {
                    event.preventDefault();
                  }
                }}
                onKeyDown={(event) => {
                  if (!wide) return;
                  if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) {
                    return;
                  }
                  const box = (event.target as Element).getBoundingClientRect();
                  if (
                    openColumnMenu(event.target as Element, box.left + 24, box.bottom - 8, false)
                  ) {
                    event.preventDefault();
                  }
                }}
              >
                {cards.slice(0, drawn).map((recipe, i) => (
                  <RecipeRow
                    key={recipe.id}
                    recipe={recipe}
                    letter={cardLetters[i]}
                    wide={wide}
                    columns={columnsShown}
                    categories={columnChoice.categories}
                    today={todayDay}
                    selecting={selecting}
                    selected={selected.has(recipe.id)}
                    onSelect={select}
                    editable={editable}
                    onEdit={editRow}
                    terms={searching ? (search?.terms ?? NO_TERMS) : NO_TERMS}
                    hit={searching ? search?.hits[recipe.id] : undefined}
                    onRest={preloadSoon}
                  />
                ))}
              </ul>
            ) : (
              <ul ref={listRef} className={`${styles.grid} ${styles.twoUp}`} data-view="cards">
                {cards.slice(0, drawn).map((recipe, i) => (
                  <RecipeCard
                    key={recipe.id}
                    recipe={recipe}
                    letter={cardLetters[i]}
                    selecting={selecting}
                    selected={selected.has(recipe.id)}
                    onSelect={select}
                    terms={searching ? (search?.terms ?? NO_TERMS) : NO_TERMS}
                    hit={searching ? search?.hits[recipe.id] : undefined}
                    onRest={preloadSoon}
                  />
                ))}
              </ul>
            )}
          </div>
          {hasMore && !firstDraw ? <div ref={moreRef} aria-hidden="true" /> : null}
        </section>
      ) : (
        <EmptyState
          disabled={!editable}
          onAdd={add}
          onSamples={() => void addSamples()}
          addingSamples={addingSamples}
          drafts={drafts}
        />
      )}
      {columnMenu && rowsShown ? (
        <ColumnMenu
          x={columnMenu.x}
          y={columnMenu.y}
          column={columnMenu.column}
          value={columnChoice}
          sortBy={sortBy}
          onChange={saveColumns}
          onSort={(by) => chooseSort(by)}
          onPanel={() => setPanelShown(true)}
          onEditSource={(() => {
            const id = columnMenu.recipeId;
            const cell = columnMenu.cell;
            const recipe = id ? recipesShown.find((r) => r.id === id) : undefined;
            if (columnMenu.column !== "source" || !cell || !recipe || recipe.draft)
              return undefined;
            if (!editable || selecting) return undefined;
            return () => setRowEdit({ recipeId: recipe.id, column: "source", anchor: cell });
          })()}
          {...(() => {
            // The recipe itself (owner's requests 2026-12-06): print it, or move it to Trash
            // with Undo, as Select's Print and Trash do; not a new recipe still a draft.
            const id = columnMenu.recipeId;
            const recipe = id ? recipesShown.find((r) => r.id === id) : undefined;
            if (!recipe || recipe.draft) return {};
            const title = recipe.title.trim() || "Untitled";
            return {
              onPrint: () => print([recipe.id]),
              onTrash: editable
                ? () => void run(trashPlan([recipe.id], Date.now()), `Moved “${title}” to Trash.`)
                : undefined,
            };
          })()}
          onClose={closeColumnMenu}
        />
      ) : null}
      {rowEdit && rowsShown && view === "list" ? (
        <RowEditBox edit={rowEdit} onClose={closeRowEdit} />
      ) : null}
      {panelShown && rowsShown ? (
        <ColumnsPanel
          value={columnChoice}
          noRoom={noRoom}
          onChange={saveColumns}
          onClose={closePanel}
        />
      ) : null}
      <p className={`${styles.hint} ${styles.footnote}`}>
        Deleted recipes stay in <Link href="/trash">Trash</Link> for 30 days.
      </p>
    </>
  );
}
