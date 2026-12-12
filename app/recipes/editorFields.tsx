import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { RECIPE_RULES, type RecipeSource } from "../../shared/recipe";
import { sourceKindOf } from "../../shared/recipeText";
import { servesOrMakesReading } from "../../shared/servings";
import { navigate } from "../navigation";
import { lineAt, lineEnd, moveLine, replaceInLine, webAddress } from "./editing";
import { described, problemsFor } from "./fieldProblems";
import editor from "./editor.module.css";
import type { EditorSession, EditorState } from "./editorSession";
import styles from "./recipes.module.css";
import { highlightWords } from "./highlight";
import { LaptopIcon } from "./LaptopIcon";
import { LazyListEditor, type ListEditorHandle } from "./listEditor/LazyListEditor";
import {
  headingChoices,
  keptIndex,
  lineLinks,
  noteLinkRows,
  noteWordLinkSpans,
  wordLinkSpans,
} from "./listEditor/lineLooks";
import type { useLinkTargets } from "./useLinkTargets";
import { LAPTOP_ICONS } from "./laptopIcons";
import { usePointer } from "./usePointer";
import { WorthALook } from "./WorthALook";

type CheckMark = { note: string; reason: string };

// The recipe editor's fields (phase C6), shared with the import review screen (phase E4), which
// edits a draft with the same boxes before it becomes a recipe.

const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

/**
 * "Alt+↑ / Alt+↓" (⌥↑ / ⌥↓ on a Mac), each key in a <kbd>: drawn as small keys on a laptop
 * (U23), as plain words elsewhere.
 */
function MoveKeys({ keys }: { keys: boolean }) {
  const laptop = usePointer() && keys;
  const alt = MAC ? "⌥" : "Alt";
  const plus = MAC ? "" : "+";
  // Phones keep the plain words (a key in a box would shape the text differently there).
  if (!laptop) return <>{`${alt}${plus}↑ / ${alt}${plus}↓`}</>;
  return (
    <>
      <kbd className={editor.key}>{alt}</kbd>
      {plus}
      <kbd className={editor.key}>↑</kbd> / <kbd className={editor.key}>{alt}</kbd>
      {plus}
      <kbd className={editor.key}>↓</kbd>
    </>
  );
}

export function Field({
  id,
  label,
  hint,
  problems = [],
  className,
  boxed = false,
  mark,
  children,
}: {
  id: string;
  label: string;
  /** Why the import review asks to check it ("Worth a look"), as a mark beside the label. */
  mark?: CheckMark | undefined;
  hint?: string | undefined;
  problems?: string[];
  className?: string | undefined;
  /**
   * A section of its own (the import review's Notes): on a laptop (U23) the label is the
   * section's heading and the box, its hint and any problem sit in a white box under it.
   */
  boxed?: boolean;
  children: ReactNode;
}) {
  const below = (
    <>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {problems.length > 0 ? (
        <p id={`${id}-problem`} className={editor.problem}>
          {problems.join(" ")}
        </p>
      ) : null}
    </>
  );
  return (
    <div className={`${editor.field} ${boxed ? editor.boxedField : ""} ${className ?? ""}`}>
      {mark ? (
        <div className={editor.labelRow}>
          <label htmlFor={id}>{label}</label>
          <WorthALook mark={mark} />
        </div>
      ) : (
        <label htmlFor={id}>{label}</label>
      )}
      {boxed ? <div className={editor.fieldBox}>{below}</div> : below}
    </div>
  );
}

/**
 * Ingredients or directions on the import review screen (phase E4): a text box, the heading
 * button and the review's own tools, and a preview of how Fennl reads the lines, with the words
 * an AI import wasn't sure of highlighted (E10). The recipe editor uses ListBox instead (U28).
 */
export function LinesBox({
  session,
  state,
  list,
  label,
  hint,
  tools,
  marks,
  fixes,
  words,
  laptopLook = false,
}: {
  session: EditorSession;
  state: EditorState;
  list: "ingredients" | "directions";
  label: string;
  /** Under the box. */
  hint?: string;
  /**
   * More buttons beside Heading (the review screen's), for the line the cursor is on. `run`
   * changes the text and says where the cursor goes next, or null to leave it; `icon` is drawn
   * beside the words on a laptop.
   */
  tools?: { label: string; icon?: string; run: (line: number) => number | null }[];
  /** Lines to point out, by line ID: why ("Check this line"). */
  marks?: ReadonlyMap<string, { note: string; reason: string }>;
  /**
   * A slip's likely fix, by line ID ("35°" → "350°"), offered as one tap beside the line's mark;
   * once taken, the mark and the button go.
   */
  fixes?: ReadonlyMap<string, { from: string; to: string }>;
  /** Words to highlight in lines, by line ID (the ones an AI import wasn't sure of, E10). */
  words?: ReadonlyMap<string, readonly string[]>;
  /** The laptop look (U23) adds icons to the buttons and draws the keys in the hint. */
  laptopLook?: boolean;
}) {
  const id = `edit-${list}`;
  const box = useRef<HTMLTextAreaElement>(null);
  const cursorTo = useRef<number | null>(null);
  const [cursorLine, setCursorLine] = useState<number | null>(null);
  const [moved, setMoved] = useState("");
  const lines = state.draft[list];
  const current = cursorLine === null ? undefined : lines[cursorLine];
  const problems = problemsFor(state.issues, list);
  const text = state.boxes[list];

  // Put the cursor back after the text changed under it (a line moved, the heading button).
  useLayoutEffect(() => {
    if (cursorTo.current === null || !box.current) return;
    box.current.setSelectionRange(cursorTo.current, cursorTo.current);
    cursorTo.current = null;
  });

  const track = () => {
    const el = box.current;
    if (!el) return;
    setCursorLine(lineAt(el.value, el.selectionStart, list));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const up = event.key === "ArrowUp";
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!up && event.key !== "ArrowDown") return;
    event.preventDefault();
    const el = event.currentTarget;
    const result = moveLine(el.value, el.selectionStart, up ? -1 : 1);
    if (!result) return;
    cursorTo.current = result.cursor;
    session.setBox(list, result.text);
    setCursorLine(lineAt(result.text, result.cursor, list));
    setMoved(up ? "Moved up" : "Moved down");
  };

  const toggleHeading = () => {
    if (cursorLine === null) return;
    session.toggleHeading(list, cursorLine);
    // Back to the end of the same line, ready to carry on typing.
    cursorTo.current = lineEnd(session.getSnapshot().boxes[list], cursorLine, list);
    box.current?.focus();
  };

  const runTool = (run: (line: number) => number | null) => {
    if (cursorLine === null) return;
    const at = run(cursorLine);
    if (at === null) return;
    cursorTo.current = at;
    const after = session.getSnapshot().boxes[list];
    setCursorLine(lineAt(after, at, list));
    box.current?.focus();
  };

  // Step numbers skip headings, as on the recipe page.
  const numbers = lines.reduce<number[]>(
    (all, line) => [...all, (all.at(-1) ?? 0) + (line.heading ? 0 : 1)],
    [],
  );

  return (
    <section className={editor.lines} aria-labelledby={`${id}-label`} data-list={list}>
      <div className={editor.linesHead}>
        <label id={`${id}-label`} htmlFor={id} className={editor.linesLabel}>
          {label}
        </label>
        <div className={editor.lineTools}>
          <button
            type="button"
            className={editor.small}
            aria-pressed={current?.heading ?? false}
            disabled={current === undefined}
            // Keep the cursor's place: the box isn't left, so it isn't tidied first.
            onMouseDown={(event) => event.preventDefault()}
            onClick={toggleHeading}
          >
            {laptopLook ? <LaptopIcon path={LAPTOP_ICONS.heading} /> : null}
            Heading
          </button>
          {tools?.map((tool) => (
            <button
              key={tool.label}
              type="button"
              className={editor.small}
              disabled={current === undefined}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runTool(tool.run)}
            >
              {laptopLook && tool.icon ? <LaptopIcon path={tool.icon} /> : null}
              {tool.label}
            </button>
          ))}
        </div>
      </div>
      <div className={editor.linesBody}>
        <div className={editor.field}>
          <textarea
            ref={box}
            {...described(id, Boolean(hint), problems)}
            className={`${styles.input} ${editor.textarea}`}
            value={text}
            rows={8}
            spellCheck
            onChange={(e) => {
              session.setBox(list, e.target.value);
              setCursorLine(lineAt(e.target.value, e.target.selectionStart, list));
            }}
            onSelect={track}
            onKeyDown={onKeyDown}
            onBlur={() => session.tidyBox(list)}
          />
          {/* Fewer words (U27, owner's choice 2026-11-21): the Heading button says what it does. */}
          {hint ? (
            <p id={`${id}-hint`} className={styles.hint}>
              {hint} <MoveKeys keys={laptopLook} /> reorders the line you&rsquo;re on.
            </p>
          ) : null}
          {problems.length > 0 ? (
            <p id={`${id}-problem`} className={editor.problem}>
              {problems.join(" ")}
            </p>
          ) : null}
          <p className="visually-hidden" aria-live="polite">
            {moved}
          </p>
        </div>
        <div className={editor.preview} role="group" aria-label={`${label}, as Fennl reads them`}>
          <p className={editor.previewTitle} aria-hidden="true">
            How Fennl reads it
          </p>
          {lines.length === 0 ? (
            <p className={styles.hint}>Nothing yet.</p>
          ) : (
            <ul className={editor.previewList}>
              {lines.map((line, i) => (
                <li
                  key={line.id}
                  className={`${line.heading ? editor.previewHeading : ""} ${
                    i === cursorLine ? editor.previewCurrent : ""
                  }`}
                >
                  {line.heading ? (
                    <span className="visually-hidden">Heading: </span>
                  ) : list === "directions" ? (
                    <span className={editor.stepNumber}>
                      {numbers[i]}
                      <span className={editor.stepDot}>.</span>
                    </span>
                  ) : null}
                  {highlightWords(line.text, words?.get(line.id) ?? []).map((piece, k) =>
                    piece.marked ? (
                      <mark key={k} className={editor.unsure}>
                        {piece.text}
                        <span className="visually-hidden"> (not sure)</span>
                      </mark>
                    ) : (
                      piece.text
                    ),
                  )}
                  {(() => {
                    const mark = marks?.get(line.id);
                    const fix = fixes?.get(line.id);
                    const fixed =
                      fix && (!line.text.includes(fix.from) || line.text.includes(fix.to));
                    if (!mark || fixed) return null;
                    return (
                      <>
                        {" "}
                        <WorthALook mark={mark} />
                        {fix ? (
                          <>
                            {" "}
                            <button
                              type="button"
                              className={editor.fixButton}
                              aria-label={`Change ${fix.from} to ${fix.to}`}
                              onClick={() => {
                                const next = replaceInLine(text, i, list, fix.from, fix.to);
                                if (next !== null) session.setBox(list, next);
                              }}
                            >
                              {fix.to}?
                            </button>
                          </>
                        ) : null}
                      </>
                    );
                  })()}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

/** The boxes typed in the recipe editor's own box (U28). */
export type ListBoxName = "ingredients" | "directions" | "notes";

const LIST_LABELS: Record<ListBoxName, string> = {
  ingredients: "Ingredients",
  directions: "Directions",
  notes: "Notes",
};

/**
 * What an empty list shows, faintly (U27's example in the margin, and the phone's hints, as one):
 * a line each, and a heading.
 */

/**
 * Ingredients, Directions or Notes in the recipe editor (U28, owner's choices 2026-11-29; moved
 * in from the test page in part 2): one box each, on CodeMirror (loaded with the editor only), the
 * words as typed with Fennl's looks drawn over them: bold headings, Directions' step numbers and
 * times, the ? on what Fennl can't read with its one-tap change, and linked words underlined.
 * Notes have headings and links but no numbers, times or ?. Headings and links are made where the
 * words are (U49): the box's toolbar over selected words, ⌘B and ⌘K, a right-click, or an empty
 * line's faint buttons. Undo and Redo are the editor's own.
 */
export function ListBox({
  session,
  state,
  box,
  editable,
  targets,
}: {
  session: EditorSession;
  state: EditorState;
  box: ListBoxName;
  /** False while editing is paused (a fieldset's disabled doesn't reach the box). */
  editable: boolean;
  /** The recipes its lines can link to (useLinkTargets). */
  targets: ReturnType<typeof useLinkTargets>;
}) {
  const id = `edit-${box}`;
  const label = LIST_LABELS[box];
  const handle = useRef<ListEditorHandle>(null);
  const problems = problemsFor(state.issues, box);
  const text = state.boxes[box];
  const list = box === "notes" ? null : box;
  const lines = list ? state.draft[list] : null;
  const choices = useMemo(
    () => (list && lines ? headingChoices(text, list, lines) : undefined),
    [list, lines, text],
  );
  const links = useMemo(
    () =>
      list && lines ? lineLinks(text, list, lines) : noteLinkRows(text, state.draft.noteLinks),
    [list, lines, text, state.draft.noteLinks],
  );
  const wordLinks = useMemo(
    () =>
      list && lines
        ? wordLinkSpans(text, list, lines)
        : noteWordLinkSpans(text, state.draft.noteLinks),
    [list, lines, text, state.draft.noteLinks],
  );
  return (
    // Not a region of its own: the box is named by its label, as a form field is.
    <section className={editor.lines} data-list={box}>
      <div className={editor.linesHead}>
        {/* A label can't point at the box (it isn't a form field): a click on it goes there. */}
        <span
          id={`${id}-label`}
          className={editor.linesLabel}
          onClick={() => handle.current?.focus()}
        >
          {label}
        </span>
      </div>
      <LazyListEditor
        ref={handle}
        kind={box}
        label={label}
        value={text}
        editable={editable}
        describedBy={problems.length > 0 ? `${id}-problem` : undefined}
        maxLength={box === "notes" ? RECIPE_RULES.notesLength : undefined}
        onChange={(next, apart, spans) =>
          apart ? session.setBoxApart(box, next, true, spans) : session.setBox(box, next, spans)
        }
        onUndo={() => void session.undo()}
        onRedo={() => void session.redo()}
        headingChoices={choices}
        onHeadingChange={(line, heading) => {
          if (!list) return;
          const index = keptIndex(session.getSnapshot().boxes[list], list, line);
          if (index >= 0) session.setHeading(list, index, heading);
        }}
        links={links}
        wordLinks={wordLinks}
        onWordLinks={(spans) => session.setWordLinks(box, spans)}
        recipes={targets.recipes}
        canLinkTo={targets.canLinkTo}
        onLink={(line, linked) => {
          if (!list) {
            session.setNoteLink(line, linked);
            return;
          }
          const now = session.getSnapshot();
          const index = keptIndex(now.boxes[list], list, line);
          const at = index >= 0 ? now.draft[list][index] : undefined;
          if (at) session.setLink(list, at.id, linked);
        }}
        // The draft keeps everything typed, so leaving for the linked recipe is safe.
        onOpenLink={(linked) => navigate(`/recipes/${linked}`)}
      />
      {problems.length > 0 ? (
        <p id={`${id}-problem`} className={editor.problem}>
          {problems.join(" ")}
        </p>
      ) : null}
    </section>
  );
}

/** Words and spacing aside, the same: "Serves 4" and "serves 4". */
const sameReading = (a: string, b: string) =>
  a
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim() ===
  b
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * "Serves or makes" (U27, owner's choice 2026-11-21): one box for how many it serves and what it
 * makes ("4", "24 cookies", "Serves 8, makes about 24 pancakes"; shared/servings.ts). On a laptop
 * Fennl says quietly at the box's end how it reads it ("Serves 4", "Makes 24 cookies"), unless
 * that's what the box already says or there isn't room.
 */
export function ServesOrMakesBox({
  session,
  state,
  className,
  mark,
}: {
  session: EditorSession;
  state: EditorState;
  className?: string | undefined;
  mark?: CheckMark | undefined;
}) {
  const id = "edit-servings";
  const problems = problemsFor(state.issues, "servings");
  const typed = state.boxes.servings;
  const read = servesOrMakesReading(state.draft.servings);
  const reading = typed.trim() && read && !sameReading(read, typed) ? read : null;
  const input = useRef<HTMLInputElement>(null);
  const said = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);
  // Whether it's on screen, so a screen reader hears it only where it's shown.
  const [shown, setShown] = useState(false);

  // Keep the typed words clear of the reading: the box makes room for it, and leaves it out
  // when it would take more than half the box. Phones don't show it (CSS), so it takes no room.
  useLayoutEffect(() => {
    const box = input.current;
    if (!box) return;
    const measure = () => {
      const width = said.current?.offsetWidth ?? 0;
      const room = width > 0 && width <= box.offsetWidth / 2;
      box.style.paddingRight = room ? `calc(${width}px + 1rem)` : "";
      setFits(width === 0 || room);
      setShown(room);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, [reading]);

  const describedBy = [
    problems.length > 0 ? `${id}-problem` : "",
    reading && shown ? `${id}-reading` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <Field id={id} label="Serves or makes" problems={problems} className={className} mark={mark}>
      <span className={editor.servesBox}>
        <input
          ref={input}
          id={id}
          aria-invalid={problems.length > 0 ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={styles.input}
          value={typed}
          placeholder="4, or 24 cookies"
          maxLength={RECIPE_RULES.shortTextLength}
          onChange={(e) => session.setBox("servings", e.target.value)}
          onBlur={() => session.tidyBox("servings")}
        />
        {reading ? (
          <span
            ref={said}
            id={`${id}-reading`}
            className={editor.reading}
            data-fits={fits ? undefined : "no"}
          >
            {reading}
          </span>
        ) : null}
      </span>
    </Field>
  );
}

export function TimeBox({
  session,
  state,
  which,
  label,
}: {
  session: EditorSession;
  state: EditorState;
  which: "prep" | "cook" | "total";
  label: string;
}) {
  const id = `edit-${which}`;
  const problems = problemsFor(state.issues, `times.${which}`);
  return (
    <Field id={id} label={label} problems={problems}>
      <input
        {...described(id, false, problems)}
        className={styles.input}
        value={state.boxes[which]}
        placeholder="1 hr 30 min"
        onChange={(e) => session.setBox(which, e.target.value)}
        onBlur={() => session.tidyBox(which)}
      />
    </Field>
  );
}

/** The kinds of source a person picks from (U51, owner's choices 2026-12-07). */
const SOURCE_CHOICES = [
  ["website", "A website"],
  ["cookbook", "A cookbook"],
  ["person", "A person"],
] as const;

type SourceChoice = (typeof SOURCE_CHOICES)[number][0];

/** The kind a source shows as: as chosen, else worked out from what's filled in (older recipes). */
function sourceChoice(source: RecipeSource): SourceChoice | null {
  const kind = source.kind && source.kind !== "other" ? source.kind : sourceKindOf(source);
  return kind === "other" ? null : kind;
}

/** A web address's site, for the site name when none is given ("foodnetwork.com"). */
function siteOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./iu, "") || null;
  } catch {
    return null;
  }
}

/**
 * Where it's from (U51, owner's choices 2026-12-07): say what it is first (a website, a cookbook,
 * a person), then only that kind's boxes show, with labels that can't be misread. Switching keeps
 * what was typed (a book's title becomes a site's name). To be looked at again later (owner's
 * request: "I am not sure this new idea is going to be the final one yet").
 */
export function SourceFields({
  session,
  state,
  mark,
}: {
  session: EditorSession;
  state: EditorState;
  /** Why the import review asks to check it, beside the heading. */
  mark?: CheckMark | undefined;
}) {
  const source = state.draft.source;
  const chosen = sourceChoice(source);
  const set = (patch: Partial<RecipeSource>) => {
    session.set({ source: { ...source, kind: chosen, ...patch } });
  };
  const text = (value: string) => (value.trim() ? value : null);
  const urlProblems = problemsFor(state.issues, "source.url");
  const box = (
    id: string,
    label: string,
    field: "name" | "author" | "page",
    options: { narrow?: boolean; hint?: string } = {},
  ) => (
    <Field
      id={id}
      label={label}
      hint={options.hint}
      className={options.narrow ? editor.narrow : undefined}
    >
      <input
        {...described(id, !!options.hint, [])}
        className={styles.input}
        value={source[field] ?? ""}
        maxLength={RECIPE_RULES.shortTextLength}
        onChange={(e) => set({ [field]: text(e.target.value) })}
      />
    </Field>
  );
  return (
    <fieldset className={editor.group}>
      <legend>
        Where it&rsquo;s from
        {mark ? <WorthALook mark={mark} /> : null}
      </legend>
      <div className={editor.groupBox}>
        <div className={editor.sourceKinds} role="radiogroup" aria-label="Where it’s from">
          {SOURCE_CHOICES.map(([kind, words]) => (
            <button
              key={kind}
              type="button"
              role="radio"
              aria-checked={chosen === kind}
              className={editor.sourceKind}
              onClick={() => set({ kind })}
            >
              {words}
            </button>
          ))}
        </div>
        {chosen === "website" ? (
          <div className={editor.row}>
            <Field id="edit-source-url" label="Web address" problems={urlProblems}>
              <input
                {...described("edit-source-url", false, urlProblems)}
                className={styles.input}
                type="url"
                inputMode="url"
                value={source.url ?? ""}
                placeholder="https://"
                maxLength={RECIPE_RULES.urlLength}
                onChange={(e) => set({ url: e.target.value || null })}
                onBlur={() => {
                  const url = webAddress(source.url ?? "");
                  // The site's name, filled in from the address when none is given.
                  set({ url, name: source.name ?? siteOf(url) });
                }}
              />
            </Field>
            {box("edit-source-name", "Site name", "name")}
            {box("edit-source-author", "Recipe by", "author")}
          </div>
        ) : chosen === "cookbook" ? (
          <div className={editor.row}>
            {box("edit-source-name", "Book title", "name")}
            {box("edit-source-author", "Author", "author")}
            {box("edit-source-page", "Page", "page", { narrow: true })}
          </div>
        ) : chosen === "person" ? (
          <div className={editor.row}>
            {box("edit-source-name", "Their name", "name", {
              hint: "Shown handwritten by the title.",
            })}
          </div>
        ) : null}
      </div>
    </fieldset>
  );
}
