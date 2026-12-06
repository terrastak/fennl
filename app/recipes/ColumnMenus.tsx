import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  addColumn,
  COLUMN_NAMES,
  COLUMN_SORTS,
  isDefaultColumns,
  LIST_COLUMNS,
  LIST_COLUMNS_DEFAULT,
  moveColumn,
  placeColumn,
  removeColumn,
  type ColumnSort,
  type ListColumn,
  type ListColumns,
} from "../../shared/listColumns";
import { createPortal } from "react-dom";
import styles from "./columnMenus.module.css";

// Choosing the recipe list's columns on a larger screen (U43 part 2, owner's choices 2026-12-05):
// a right-click on a column's value opens a small menu (sort by it, move it left or right, hide
// it, add a column right after it, or the Columns panel), and ⋯ › Columns… opens the panel (drag
// to reorder, ✕, +, the categories under the title, Put back Fennl's columns). Every change is
// kept with the account at once. There are no headings to click: this is how columns change.

const EDGE = 8;

/** Kept inside the window: the menu opens at the pointer, moved in from an edge it would cross. */
function useInWindow(ref: React.RefObject<HTMLElement | null>, x: number, y: number) {
  const [at, setAt] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    setAt({
      left: Math.max(EDGE, Math.min(x, window.innerWidth - box.width - EDGE)),
      top: Math.max(EDGE, Math.min(y, window.innerHeight - box.height - EDGE)),
    });
  }, [ref, x, y]);
  return at;
}

/** Up and down through a menu's items with the arrow keys; Home and End to the ends. */
function moveFocus(menu: HTMLElement | null, event: KeyboardEvent, current: Element | null) {
  if (!menu) return false;
  const items = [
    ...menu.querySelectorAll<HTMLElement>("[role=menuitem]:not([aria-disabled=true])"),
  ];
  if (items.length === 0) return false;
  const at = items.indexOf(current as HTMLElement);
  let next: HTMLElement | undefined;
  if (event.key === "ArrowDown") next = items[(at + 1) % items.length];
  else if (event.key === "ArrowUp") next = items[(at - 1 + items.length) % items.length];
  else if (event.key === "Home") next = items[0];
  else if (event.key === "End") next = items[items.length - 1];
  if (!next) return false;
  event.preventDefault();
  next.focus();
  return true;
}

function Item({
  children,
  side,
  disabled = false,
  onChoose,
  popup,
  onEnter,
}: {
  children: ReactNode;
  side?: ReactNode;
  disabled?: boolean;
  onChoose: () => void;
  /** A submenu: opened by this item. */
  popup?: boolean;
  onEnter?: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={styles.item}
      aria-disabled={disabled || undefined}
      aria-haspopup={popup ? "menu" : undefined}
      tabIndex={-1}
      onPointerEnter={onEnter}
      onClick={() => {
        if (!disabled) onChoose();
      }}
    >
      <span className={styles.itemWords}>{children}</span>
      {side ? (
        <span className={styles.side} aria-hidden="true">
          {side}
        </span>
      ) : null}
    </button>
  );
}

export function ColumnMenu({
  x,
  y,
  column,
  value,
  sortBy,
  onChange,
  onSort,
  onPanel,
  onEditSource,
  onPrint,
  onTrash,
  onClose,
}: {
  x: number;
  y: number;
  /** The column right-clicked, or null for the title or photo (only adding and the panel). */
  column: ListColumn | null;
  value: ListColumns;
  sortBy: string;
  onChange: (next: ListColumns) => void;
  onSort: (by: ColumnSort) => void;
  onPanel: () => void;
  /** Edit source… (U43 part 3): on the Source column of a recipe that can be changed. */
  onEditSource?: (() => void) | undefined;
  /** Print this recipe (owner's request 2026-12-06): on a recipe's row. */
  onPrint?: (() => void) | undefined;
  /** Move to Trash, with Undo (owner's request 2026-12-06): on a recipe's row, editing allowed. */
  onTrash?: (() => void) | undefined;
  /** Closed; `refocus` when by the keyboard, so the focus goes back where it was. */
  onClose: (refocus: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const sub = useRef<HTMLDivElement>(null);
  const addItem = useRef<HTMLDivElement>(null);
  const at = useInWindow(menu, x, y);
  const [adding, setAdding] = useState(false);
  const [subAt, setSubAt] = useState<{ left: number; top: number } | null>(null);
  const name = column ? COLUMN_NAMES[column] : null;
  const sort = column ? COLUMN_SORTS[column] : undefined;
  const index = column ? value.columns.indexOf(column) : -1;
  const hidden = LIST_COLUMNS.filter((c) => !value.columns.includes(c));

  // The first item has the focus as it opens, so the arrow keys work at once.
  useEffect(() => {
    menu.current?.querySelector<HTMLElement>("[role=menuitem]:not([aria-disabled=true])")?.focus();
  }, []);

  // A click anywhere else, scrolling or the window changing closes it.
  useEffect(() => {
    const away = (event: Event) => {
      const target = event.target as Node;
      if (menu.current?.contains(target) || sub.current?.contains(target)) return;
      onClose(false);
    };
    const gone = () => onClose(false);
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("scroll", gone, { passive: true });
    window.addEventListener("resize", gone);
    window.addEventListener("blur", gone);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("scroll", gone);
      window.removeEventListener("resize", gone);
      window.removeEventListener("blur", gone);
    };
  }, [onClose]);

  // The submenu opens beside "Add a column", on whichever side has room.
  useLayoutEffect(() => {
    if (!adding) return;
    const item = addItem.current?.getBoundingClientRect();
    const box = sub.current?.getBoundingClientRect();
    if (!item || !box) return;
    const right = item.right - 4;
    const left = right + box.width > window.innerWidth - EDGE ? item.left - box.width + 4 : right;
    setSubAt({
      left: Math.max(EDGE, left),
      top: Math.max(EDGE, Math.min(item.top - 6, window.innerHeight - box.height - EDGE)),
    });
  }, [adding]);

  const change = (columns: ListColumn[]) => onChange({ ...value, columns });
  const move = (by: -1 | 1) => {
    if (column) change(moveColumn(value.columns, column, by));
  };
  const done = (act: () => void) => () => {
    act();
    onClose(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (adding) {
        setAdding(false);
        addItem.current?.querySelector<HTMLElement>("button")?.focus();
      } else onClose(true);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      onClose(true);
      return;
    }
    // Alt and the arrows move the column, the menu staying open.
    if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      move(event.key === "ArrowLeft" ? -1 : 1);
      return;
    }
    const inSub = sub.current?.contains(document.activeElement) ?? false;
    if (inSub && event.key === "ArrowLeft") {
      event.preventDefault();
      setAdding(false);
      addItem.current?.querySelector<HTMLElement>("button")?.focus();
      return;
    }
    if (!inSub && event.key === "ArrowRight" && addItem.current?.contains(document.activeElement)) {
      event.preventDefault();
      if (hidden.length > 0) setAdding(true);
      return;
    }
    moveFocus(inSub ? sub.current : menu.current, event, document.activeElement);
  };

  // Its focus lands in the submenu once it's drawn.
  useEffect(() => {
    if (adding && subAt) sub.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }, [adding, subAt]);

  return (
    <div onKeyDown={onKeyDown} data-popup-open="">
      <div
        ref={menu}
        role="menu"
        aria-label={name ?? "Columns"}
        className={styles.menu}
        style={{ left: at.left, top: at.top }}
        onContextMenu={(event) => event.preventDefault()}
      >
        {onPrint || onTrash ? (
          <>
            {onPrint ? (
              <Item onChoose={done(onPrint)} onEnter={() => setAdding(false)}>
                Print this recipe
              </Item>
            ) : null}
            {onTrash ? (
              <Item onChoose={done(onTrash)} onEnter={() => setAdding(false)}>
                Move to Trash
              </Item>
            ) : null}
            <hr className={styles.rule} />
          </>
        ) : null}
        {name ? (
          <p className={styles.heading} aria-hidden="true">
            {name}
          </p>
        ) : null}
        {onEditSource ? (
          <>
            <Item onChoose={done(onEditSource)} onEnter={() => setAdding(false)}>
              Edit source…
            </Item>
            <hr className={styles.rule} />
          </>
        ) : null}
        {sort ? (
          <Item
            onChoose={done(() => onSort(sort))}
            side={sortBy === sort ? "✓" : undefined}
            onEnter={() => setAdding(false)}
          >
            Sort by {name?.toLocaleLowerCase()}
          </Item>
        ) : null}
        {column ? (
          <>
            {sort ? <hr className={styles.rule} /> : null}
            <Item
              disabled={index <= 0}
              onChoose={done(() => move(-1))}
              side="Alt ←"
              onEnter={() => setAdding(false)}
            >
              Move left
            </Item>
            <Item
              disabled={index < 0 || index >= value.columns.length - 1}
              onChoose={done(() => move(1))}
              side="Alt →"
              onEnter={() => setAdding(false)}
            >
              Move right
            </Item>
            <Item
              onChoose={done(() => change(removeColumn(value.columns, column)))}
              onEnter={() => setAdding(false)}
            >
              Hide “{name}”
            </Item>
            <hr className={styles.rule} />
          </>
        ) : null}
        <div ref={addItem}>
          <Item
            popup
            disabled={hidden.length === 0}
            side="▸"
            onEnter={() => setAdding(hidden.length > 0)}
            onChoose={() => setAdding(true)}
          >
            Add a column
          </Item>
        </div>
        <Item onChoose={done(onPanel)} onEnter={() => setAdding(false)}>
          Columns…
        </Item>
      </div>
      {adding ? (
        <div
          ref={sub}
          role="menu"
          aria-label="Add a column"
          className={styles.menu}
          style={subAt ?? { left: -9999, top: 0 }}
          onContextMenu={(event) => event.preventDefault()}
        >
          {hidden.map((c) => (
            <Item key={c} onChoose={done(() => change(addColumn(value.columns, c, column)))}>
              {COLUMN_NAMES[c]}
            </Item>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The panel from ⋯ › Columns…: the columns shown in order, the ones to add, and the rest. */
export function ColumnsPanel({
  value,
  noRoom,
  onChange,
  onClose,
}: {
  value: ListColumns;
  /** Chosen columns this window has no room for (left off from the right-hand end). */
  noRoom: readonly ListColumn[];
  onChange: (next: ListColumns) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const titleId = useId();
  const [say, setSay] = useState("");
  // A column picked up with the mouse (owner's request 2026-12-06, as the left panel's categories
  // move): it lifts off as a card that follows the pointer, its place stays outlined, and a line
  // shows where it goes; the order changes when it's let go. `pending` is a press not yet a drag.
  const [dragging, setDragging] = useState<ColumnDrag | null>(null);
  const draggingNow = useRef<ColumnDrag | null>(null);
  const pending = useRef<{ column: ListColumn; x: number; y: number } | null>(null);
  const showDrag = (next: ColumnDrag | null) => {
    draggingNow.current = next;
    setDragging(next);
  };
  const order = value.columns;
  const hidden = LIST_COLUMNS.filter((c) => !value.columns.includes(c));
  // Under ⋯, its right edge lined up with it.
  const [at] = useState(() => {
    const more = document.querySelector<HTMLElement>(
      "[data-head-actions] [aria-label='More actions']",
    );
    const box = more?.getBoundingClientRect();
    return box
      ? { right: Math.max(EDGE, window.innerWidth - box.right), top: box.bottom + 6 }
      : { right: 24, top: 80 };
  });

  // The focus goes in as it opens (only then: not each time the page draws it again).
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, []);

  useEffect(() => {
    const away = (event: Event) => {
      const target = event.target as Element;
      if (panel.current?.contains(target)) return;
      // ⋯ itself toggles it.
      if (target.closest?.("[aria-label='More actions']")) return;
      onClose();
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        // Escape while a column is held puts it down where it was.
        if (draggingNow.current) {
          draggingNow.current = null;
          pending.current = null;
          setDragging(null);
        } else onClose();
      }
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", escape);
    };
  }, [onClose]);

  const change = (columns: ListColumn[]) => onChange({ ...value, columns });

  const moveBy = (column: ListColumn, by: -1 | 1) => {
    const next = moveColumn(value.columns, column, by);
    if (next === value.columns) return;
    change(next);
    setSay(`Moved ${COLUMN_NAMES[column]} to place ${next.indexOf(column) + 1}.`);
    refocus.current = column;
  };
  // Moving its row in the page takes the focus from the handle: given back as soon as the list
  // has the new order (which can come a moment later, once the choice is kept).
  const refocus = useRef<ListColumn | null>(null);
  useLayoutEffect(() => {
    const column = refocus.current;
    if (!column) return;
    const handle = list.current?.querySelector<HTMLElement>(`li[data-column="${column}"] button`);
    if (!handle) return;
    handle.focus({ preventScroll: true });
    if (document.activeElement === handle) refocus.current = null;
  }, [value.columns]);

  // While a column is held, the mouse shows it (as the left panel's categories do).
  const held = dragging !== null;
  useEffect(() => {
    if (!held) return;
    document.documentElement.dataset.columnDrag = "";
    return () => {
      delete document.documentElement.dataset.columnDrag;
    };
  }, [held]);

  /** Where a column held at this height would go, and the line that shows it. */
  const placeAt = (column: ListColumn, y: number) => {
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("li[data-column]") ?? [])];
    const boxes = rows.map((row) => row.getBoundingClientRect());
    const others = rows.filter((row) => row.dataset.column !== column);
    let place = others.findIndex((row) => {
      const box = row.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    if (place < 0) place = others.length;
    const next = placeColumn(value.columns, column, place);
    // The line goes between rows as they stand: above the row it would go before, or under
    // the last one.
    const before = others[place];
    const lineY = before
      ? before.getBoundingClientRect().top
      : (boxes[boxes.length - 1]?.bottom ?? y);
    return { next, lineY: Math.round(lineY) };
  };
  const press = (column: ListColumn) => (event: PointerEvent<HTMLLIElement>) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    // ✕ removes it; it isn't something to pick up by.
    if ((event.target as Element).closest(`.${styles.remove}`)) return;
    event.preventDefault();
    pending.current = { column, x: event.clientX, y: event.clientY };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The moves still come while the pointer is over the panel.
    }
  };
  const move = (event: PointerEvent<HTMLLIElement>) => {
    const start = pending.current;
    if (!start) return;
    const now = draggingNow.current;
    if (!now) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < DRAG_THRESHOLD) return;
      const box = event.currentTarget.getBoundingClientRect();
      const { next, lineY } = placeAt(start.column, event.clientY);
      showDrag({
        column: start.column,
        x: event.clientX,
        y: event.clientY,
        grabX: start.x - box.left,
        left: box.left,
        width: box.width,
        next,
        lineY,
      });
      return;
    }
    const { next, lineY } = placeAt(now.column, event.clientY);
    showDrag({ ...now, x: event.clientX, y: event.clientY, next, lineY });
  };
  const letGo = () => {
    const now = draggingNow.current;
    pending.current = null;
    if (!now) return;
    showDrag(null);
    if (now.next.join() !== value.columns.join()) {
      change(now.next);
      setSay(`Moved ${COLUMN_NAMES[now.column]} to place ${now.next.indexOf(now.column) + 1}.`);
    }
  };

  return (
    <div
      ref={panel}
      role="dialog"
      aria-labelledby={titleId}
      className={styles.panel}
      style={{ right: at.right, top: at.top }}
      data-popup-open=""
    >
      <p id={titleId} className={styles.heading}>
        Columns in the list
      </p>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={value.categories}
          onChange={(event) => onChange({ ...value, categories: event.target.checked })}
        />
        Categories under the title
      </label>
      <hr className={styles.rule} />
      {order.length > 0 ? (
        <ul ref={list} className={styles.shown} aria-label="Columns shown">
          {order.map((column) => (
            <li
              key={column}
              data-column={column}
              className={`${styles.movable} ${dragging?.column === column ? styles.from : ""}`}
              onPointerDown={press(column)}
              onPointerMove={move}
              onPointerUp={letGo}
              onPointerCancel={letGo}
            >
              <button
                type="button"
                className={styles.handle}
                aria-label={`Move ${COLUMN_NAMES[column]}`}
                aria-describedby={`${titleId}-how`}
                onKeyDown={(event) => {
                  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                    event.preventDefault();
                    moveBy(column, event.key === "ArrowUp" ? -1 : 1);
                  }
                }}
              >
                <svg width="12" height="16" viewBox="0 0 12 16" aria-hidden="true">
                  {[3, 8, 13].map((cy) => (
                    <g key={cy}>
                      <circle cx="3.5" cy={cy} r="1.3" fill="currentColor" />
                      <circle cx="8.5" cy={cy} r="1.3" fill="currentColor" />
                    </g>
                  ))}
                </svg>
              </button>
              <span className={styles.name}>
                {COLUMN_NAMES[column]}
                {noRoom.includes(column) ? (
                  <span className={styles.noRoom}> · no room in this window</span>
                ) : null}
              </span>
              <button
                type="button"
                className={styles.remove}
                aria-label={`Remove ${COLUMN_NAMES[column]}`}
                title="Remove"
                onClick={() => change(removeColumn(value.columns, column))}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {dragging
        ? createPortal(<HeldColumn drag={dragging} now={value.columns} />, document.body)
        : null}
      <p id={`${titleId}-how`} className="visually-hidden">
        Drag, or press the up and down arrows, to change the order.
      </p>
      {hidden.length > 0 ? (
        <>
          <hr className={styles.rule} />
          <p className={styles.heading}>Add</p>
          <ul className={styles.shown} aria-label="Columns to add">
            {hidden.map((column) => (
              <li key={column}>
                <button
                  type="button"
                  className={styles.add}
                  onClick={() => change(addColumn(value.columns, column))}
                >
                  <span className={styles.plus} aria-hidden="true">
                    +
                  </span>
                  {COLUMN_NAMES[column]}
                  <span className="visually-hidden"> (add)</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <hr className={styles.rule} />
      <button
        type="button"
        className={styles.putBack}
        disabled={isDefaultColumns(value)}
        onClick={() => onChange(LIST_COLUMNS_DEFAULT)}
      >
        Put back Fennl’s columns
      </button>
      <p role="status" className="visually-hidden">
        {say}
      </p>
    </div>
  );
}

/** How far the mouse moves, pressed, before a click becomes a drag. */
const DRAG_THRESHOLD = 5;

/** A column held with the mouse in the Columns panel. */
interface ColumnDrag {
  column: ListColumn;
  /** The pointer now. */
  x: number;
  y: number;
  /** Where across the row it was picked up, so the card moves sideways with the mouse from there. */
  grabX: number;
  /** The rows' left edge and width, for the card and the line. */
  left: number;
  width: number;
  /** The order if it's let go here. */
  next: ListColumn[];
  /** Where the line goes, from the window's top. */
  lineY: number;
}

/** The column lifted under the mouse, and the line where it would go (none where it is now). */
function HeldColumn({ drag, now }: { drag: ColumnDrag; now: readonly ListColumn[] }) {
  const moved = drag.next.join() !== now.join();
  return (
    <>
      {moved ? (
        <div
          className={styles.dropLine}
          data-drop-line=""
          aria-hidden="true"
          style={{ left: drag.left, width: drag.width, top: drag.lineY }}
        />
      ) : null}
      <div
        className={styles.held}
        data-drag-lifted=""
        aria-hidden="true"
        // Just under the mouse, as the left panel's categories, so the line stays in sight.
        style={{ left: drag.x - drag.grabX + 8, top: drag.y + 6, width: drag.width - 8 }}
      >
        <svg width="12" height="16" viewBox="0 0 12 16" aria-hidden="true">
          {[3, 8, 13].map((cy) => (
            <g key={cy}>
              <circle cx="3.5" cy={cy} r="1.3" fill="currentColor" />
              <circle cx="8.5" cy={cy} r="1.3" fill="currentColor" />
            </g>
          ))}
        </svg>
        {COLUMN_NAMES[drag.column]}
      </div>
    </>
  );
}
