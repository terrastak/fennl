import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import { RECIPE_RULES, type Recipe, type RecipeMade, type RecipeTime } from "../../shared/recipe";
import { formatServesOrMakes, parseServesOrMakes } from "../../shared/servings";
import { sourceKindOf, timeFromText } from "../../shared/recipeText";
import type { RecipeDetail } from "../sync/dbProtocol";
import { useRecipe } from "../sync/useSync";
import { webAddress } from "./editing";
import { firstName, localDay, madeAgo, timeText } from "./format";
import { saveChange } from "./saveChange";
import { usePointer } from "./usePointer";
import styles from "./rowEdits.module.css";
import recipeStyles from "./recipes.module.css";

// Changing a recipe from its row in the list (U43 part 3, owner's choices 2026-12-06): on a larger
// screen a click on a time, Serves or Last made opens a small box under it, and the Source column's
// right-click menu has Edit source…. Saving changes the recipe at once, as editing that one part
// and pressing Done does; Last made adds or removes "made it" days. Stars and the heart are set in
// the row itself (RecipeRow).

/** What a click on a row's value can change. */
export type RowEditColumn = "time" | "prep" | "cook" | "serves" | "source" | "made";

export interface RowEdit {
  recipeId: string;
  column: RowEditColumn;
  /** The value clicked: the box opens under it, and the focus goes back to it. */
  anchor: HTMLElement;
  /** Just the choices, when the button opening it already says what it holds (Last made on the
   *  recipe page). */
  bare?: boolean;
}

const TIME_NAMES = { time: "Total time", prep: "Prep time", cook: "Cook time" } as const;
const TIME_KEYS = { time: "total", prep: "prep", cook: "cook" } as const;
const EDGE = 8;

/** "December 6" this year, "December 6, 2025" otherwise. */
function longDay(day: string, today: string): string {
  const [year, month, date] = day.split("-").map(Number);
  const when = new Date(year ?? 1970, (month ?? 1) - 1, date ?? 1);
  return when.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
  });
}

/** The box for one value, under the value clicked (above it when there's no room below). */
export function RowEditBox({ edit, onClose }: { edit: RowEdit; onClose: () => void }) {
  const detail = useRecipe(edit.recipeId);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const anchor = edit.anchor;
  const close = useCallback(
    (refocus: boolean) => {
      onClose();
      if (refocus && anchor.isConnected) anchor.focus();
    },
    [onClose, anchor],
  );

  // Placed once it's drawn: under the value, kept inside the window.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !detail) return;
    const cell = edit.anchor.getBoundingClientRect();
    const size = el.getBoundingClientRect();
    const below = cell.bottom + 6;
    const top =
      below + size.height > window.innerHeight - EDGE && cell.top - size.height - 6 > EDGE
        ? cell.top - size.height - 6
        : below;
    const left = Math.max(
      EDGE,
      Math.min(cell.left - 8, document.documentElement.clientWidth - size.width - EDGE),
    );
    setAt({ left: left + window.scrollX, top: top + window.scrollY });
  }, [detail, edit.anchor]);

  // A click anywhere else or the window changing size closes it; the value clicked toggles it.
  useEffect(() => {
    const away = (event: Event) => {
      const target = event.target as Node;
      if (box.current?.contains(target) || anchor.contains(target)) return;
      close(false);
    };
    const resized = () => close(false);
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("resize", resized);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("resize", resized);
    };
  }, [anchor, close]);

  // The first box or button has the focus once it's placed.
  const placed = at !== null;
  useEffect(() => {
    if (placed) box.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, [placed]);

  if (!detail) return null;
  const recipe = detail.recipe;
  const label =
    edit.column === "made"
      ? "Last made"
      : edit.column === "serves"
        ? "Serves or makes"
        : edit.column === "source"
          ? "Source"
          : TIME_NAMES[edit.column];
  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={`${label}: ${recipe.title.trim() || "Untitled"}`}
      className={styles.box}
      style={at ?? { left: -9999, top: 0 }}
      data-popup-open=""
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close(true);
        }
      }}
    >
      {edit.column === "made" ? (
        <MadeChoices detail={detail} bare={edit.bare ?? false} onDone={() => close(true)} />
      ) : edit.column === "source" ? (
        <SourceForm recipe={recipe} onDone={() => close(true)} />
      ) : edit.column === "serves" ? (
        <TextForm
          label={label}
          initial={formatServesOrMakes(recipe.servings)}
          check={(text) =>
            parseServesOrMakes(text).count === 0 ? "Serves 0 isn’t a number Fennl can use." : null
          }
          onSave={(text) => {
            const servings = parseServesOrMakes(text);
            if (formatServesOrMakes(servings) === formatServesOrMakes(recipe.servings)) return;
            void saveChange({
              kind: "recipe",
              id: recipe.id,
              fields: { servings },
              changedAt: Date.now(),
            });
          }}
          onDone={() => close(true)}
        />
      ) : (
        <TextForm
          label={label}
          initial={timeText(recipe.times[TIME_KEYS[edit.column]]) ?? ""}
          placeholder="1 hr 15 min"
          onSave={(text) => {
            const key = TIME_KEYS[edit.column as keyof typeof TIME_KEYS];
            const time: RecipeTime = text.trim()
              ? timeFromText(text)
              : { minutes: null, text: null };
            if (timeText(time) === timeText(recipe.times[key])) return;
            void saveChange({
              kind: "recipe",
              id: recipe.id,
              fields: { times: { ...recipe.times, [key]: time } },
              changedAt: Date.now(),
            });
          }}
          onDone={() => close(true)}
        />
      )}
    </div>,
    document.body,
  );
}

function Actions({ onCancel }: { onCancel: () => void }) {
  return (
    <div className={styles.actions}>
      <button type="submit" className={`${recipeStyles.primary} ${styles.save}`}>
        Save
      </button>
      <button type="button" className={styles.plain} onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

function TextForm({
  label,
  initial,
  placeholder,
  check,
  onSave,
  onDone,
}: {
  label: string;
  initial: string;
  placeholder?: string;
  check?: (text: string) => string | null;
  onSave: (text: string) => void;
  onDone: () => void;
}) {
  const id = useId();
  const [text, setText] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const wrong = check?.(text) ?? null;
    if (wrong) return setProblem(wrong);
    onSave(text);
    onDone();
  };
  return (
    <form className={styles.form} onSubmit={submit}>
      <label htmlFor={`${id}-box`} className={styles.label}>
        {label}
      </label>
      <input
        id={`${id}-box`}
        className={styles.input}
        value={text}
        placeholder={placeholder}
        maxLength={RECIPE_RULES.shortTextLength}
        aria-describedby={problem ? `${id}-problem` : undefined}
        aria-invalid={problem ? true : undefined}
        onChange={(event) => {
          setText(event.target.value);
          setProblem(null);
        }}
      />
      {problem ? (
        <p id={`${id}-problem`} className={styles.problem}>
          {problem}
        </p>
      ) : null}
      <Actions onCancel={onDone} />
    </form>
  );
}

/** Edit source… (from the Source column's right-click menu): its name and web address. */
function SourceForm({ recipe, onDone }: { recipe: Recipe; onDone: () => void }) {
  const id = useId();
  const [name, setName] = useState(recipe.source.name ?? "");
  const [address, setAddress] = useState(recipe.source.url ?? "");
  const [problem, setProblem] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const url = webAddress(address);
    if (url !== null && !validWebAddress(url)) return setProblem(true);
    const named = name.trim() || null;
    const source = recipe.source;
    if (named === (source.name?.trim() || null) && url === (source.url?.trim() || null)) {
      return onDone();
    }
    const next = { ...source, name: named, url };
    void saveChange({
      kind: "recipe",
      id: recipe.id,
      // The kind picked in the editor stays (U51); else worked out from what's filled in.
      fields: {
        source: {
          ...next,
          kind: source.kind && source.kind !== "other" ? source.kind : sourceKindOf(next),
        },
      },
      changedAt: Date.now(),
    });
    onDone();
  };
  return (
    // Fennl says what's wrong with the address itself, beside it.
    <form className={styles.form} onSubmit={submit} noValidate>
      <label htmlFor={`${id}-name`} className={styles.label}>
        Source
      </label>
      <input
        id={`${id}-name`}
        className={styles.input}
        value={name}
        maxLength={RECIPE_RULES.shortTextLength}
        onChange={(event) => setName(event.target.value)}
      />
      <label htmlFor={`${id}-url`} className={styles.label}>
        Web address
      </label>
      <input
        id={`${id}-url`}
        className={styles.input}
        type="url"
        inputMode="url"
        placeholder="https://"
        value={address}
        maxLength={RECIPE_RULES.urlLength}
        aria-describedby={problem ? `${id}-problem` : undefined}
        aria-invalid={problem ? true : undefined}
        onChange={(event) => {
          setAddress(event.target.value);
          setProblem(false);
        }}
      />
      {problem ? (
        <p id={`${id}-problem`} className={styles.problem}>
          That isn&rsquo;t a web address.
        </p>
      ) : null}
      <Actions onCancel={onDone} />
    </form>
  );
}

/** An address the server takes: http or https, a site name with a dot, no spaces. */
function validWebAddress(value: string): boolean {
  if (value.length > RECIPE_RULES.urlLength || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    // Chrome turns spaces in a site's name into %20 rather than refusing it.
    if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/i.test(url.hostname)) return false;
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Last made: when, and by whom when the recipe box is shared; "I made it today", another day, or
 * Remove the latest day (every "made it" on it).
 */
function MadeChoices({
  detail,
  bare,
  onDone,
}: {
  detail: RecipeDetail;
  bare: boolean;
  onDone: () => void;
}) {
  const id = useId();
  const today = localDay();
  const me = detail.members[0]?.userId ?? "";
  const shared = detail.members.length > 1;
  const made = detail.made;
  const last: RecipeMade | null = made[0] ?? null;
  const [picking, setPicking] = useState(false);
  const [day, setDay] = useState(today);
  const dayBox = useRef<HTMLInputElement>(null);
  // On a phone or tablet, Pick another day… opens the device's own calendar, whose ✓ saves the day
  // and ✕ leaves it (owner's request 2026-12-12: no second Save or Cancel after it).
  const laptop = usePointer();
  const nativeDay = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (picking) dayBox.current?.focus();
  }, [picking]);
  const recipeId = detail.recipe.id;
  const add = useCallback(
    (on: string) => {
      if (!made.some((m) => m.userId === me && m.madeOn === on)) {
        void saveChange({
          kind: "made",
          id: crypto.randomUUID(),
          recipeId,
          madeOn: on,
          changedAt: Date.now(),
        });
      }
      onDone();
    },
    [made, me, recipeId, onDone],
  );
  const remove = (on: string) => {
    for (const m of made.filter((m) => m.madeOn === on)) {
      void saveChange({
        kind: "made",
        id: m.id,
        recipeId,
        madeOn: m.madeOn,
        deleted: true,
        changedAt: Date.now(),
      });
    }
    onDone();
  };
  useEffect(() => {
    const box = nativeDay.current;
    if (!box) return;
    // The calendar's ✓: "change" comes once the day is chosen, never while scrolling through.
    const chosen = () => {
      if (box.value && box.value <= today) add(box.value);
    };
    box.addEventListener("change", chosen);
    return () => box.removeEventListener("change", chosen);
  }, [today, laptop, add]);
  const days = [...new Set(made.map((m) => m.madeOn))];
  const removeAll = () => {
    const at = Date.now();
    for (const m of made) {
      void saveChange({
        kind: "made",
        id: m.id,
        recipeId,
        madeOn: m.madeOn,
        deleted: true,
        changedAt: at,
      });
    }
    onDone();
  };
  const who = (userId: string) => {
    if (userId === me) return "you";
    const member = detail.members.find((m) => m.userId === userId);
    return member ? firstName(member.name) : "someone";
  };
  const ago = last ? madeAgo(last.madeOn, today).replace(/^Made /, "") : "";
  const when = last
    ? `${ago.charAt(0).toUpperCase()}${ago.slice(1)}, ${longDay(last.madeOn, today)}${
        shared ? `, by ${who(last.userId)}` : ""
      }`
    : "Not made yet";
  const madeToday = made.some((m) => m.userId === me && m.madeOn === today);
  return (
    <div className={styles.form}>
      {bare ? null : (
        <>
          <p className={styles.label}>Last made</p>
          <p className={styles.hint}>{when}</p>
        </>
      )}
      {picking ? (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (day && day <= today) add(day);
          }}
        >
          <label htmlFor={`${id}-day`} className="visually-hidden">
            The day you made it
          </label>
          <input
            ref={dayBox}
            id={`${id}-day`}
            className={styles.input}
            type="date"
            max={today}
            value={day}
            required
            onChange={(event) => setDay(event.target.value)}
          />
          <Actions onCancel={() => setPicking(false)} />
        </form>
      ) : (
        <div className={styles.choices}>
          {madeToday ? null : (
            <button type="button" className={styles.choice} onClick={() => add(today)}>
              I made it today
            </button>
          )}
          {laptop ? (
            <button type="button" className={styles.choice} onClick={() => setPicking(true)}>
              Pick another day…
            </button>
          ) : (
            <label className={`${styles.choice} ${styles.dayChoice}`}>
              Pick another day…
              <input
                ref={nativeDay}
                type="date"
                max={today}
                className={styles.dayChoiceBox}
                aria-label="Pick another day"
              />
            </label>
          )}
          {last ? (
            <button type="button" className={styles.choice} onClick={() => remove(last.madeOn)}>
              Remove {last.madeOn === today ? "today" : longDay(last.madeOn, today)}
            </button>
          ) : null}
          {/* Back to "Not made yet" in one go (owner's request 2026-12-07); with one day, the
              line above does that. */}
          {days.length > 1 ? (
            <button type="button" className={styles.choice} onClick={removeAll}>
              Remove all {days.length} dates
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
