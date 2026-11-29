import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ListKind } from "../../shared/recipeLines";
import type { CursorState } from "../recipes/listEditor/extensions";
import { ListEditor, type ListEditorHandle } from "../recipes/listEditor/ListEditor";
import { EXAMPLE } from "./example";
import { TrialSession } from "./trialSession";
import styles from "./editorTrial.module.css";

// The editor test page (U28, /editor-trial, owner's choice 2026-11-29): the new Ingredients and
// Directions boxes, on CodeMirror, to try on an iPhone and an Android phone (typing, autocorrect,
// dictation, selecting) before they go into the recipe editor. No sign-in; nothing is saved or
// sent anywhere.

/** Lines that would link to the pie crust recipe, for the link mark in the margin. */
function linkedLines(text: string): number[] {
  return text.split("\n").flatMap((line, i) => (/Flaky Pie Crust/.test(line) ? [i] : []));
}

function ListBox({
  kind,
  label,
  session,
  text,
  choices,
}: {
  kind: ListKind;
  label: string;
  session: TrialSession;
  text: string;
  choices: ReadonlyMap<number, boolean>;
}) {
  const box = useRef<ListEditorHandle>(null);
  const [cursor, setCursor] = useState<CursorState | null>(null);
  const links = useMemo(() => linkedLines(text), [text]);
  const id = `trial-${kind}`;
  return (
    // The words as the session holds them, every blank line included, for the page's tests.
    <section className={styles.list} aria-labelledby={id} data-text={text}>
      <div className={styles.listHead}>
        <h2 id={id} className={styles.listLabel}>
          {label}
        </h2>
        <button
          type="button"
          className={styles.tool}
          aria-pressed={cursor?.heading ?? false}
          disabled={!cursor || cursor.blank}
          // Keep the cursor where it is.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            box.current?.toggleHeading();
            box.current?.focus();
          }}
        >
          Heading
        </button>
      </div>
      <ListEditor
        ref={box}
        kind={kind}
        label={label}
        value={text}
        onChange={(next, apart) => session.setText(kind, next, apart)}
        onUndo={() => session.undo()}
        onRedo={() => session.redo()}
        headingChoices={choices}
        onHeadingChange={(line, heading) => session.setHeading(kind, line, heading)}
        links={links}
        // Known once the box has been typed in, as in the recipe editor.
        onCursor={(next) => setCursor((was) => (was || next.focused ? next : null))}
      />
    </section>
  );
}

export function EditorTrial() {
  const [session] = useState(() => new TrialSession(EXAMPLE));
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);

  return (
    <main className={styles.page}>
      <h1 className={styles.title}>Editor test</h1>
      <p className={styles.lead}>The new Ingredients and Directions boxes. Nothing is saved.</p>

      <div className={styles.bar}>
        <span className={styles.recipe}>Chicken Pot Pie</span>
        <div className={styles.barButtons}>
          <button
            type="button"
            className={styles.tool}
            disabled={!state.canUndo}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => session.undo()}
          >
            Undo
          </button>
          <button
            type="button"
            className={styles.tool}
            disabled={!state.canRedo}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => session.redo()}
          >
            Redo
          </button>
          <button type="button" className={styles.tool} onClick={() => session.reset()}>
            Start again
          </button>
        </div>
      </div>

      <div className={styles.lists}>
        <ListBox
          kind="ingredients"
          label="Ingredients"
          session={session}
          text={state.ingredients.text}
          choices={state.ingredients.choices}
        />
        <ListBox
          kind="directions"
          label="Directions"
          session={session}
          text={state.directions.text}
          choices={state.directions.choices}
        />
      </div>

      <section className={styles.try} aria-labelledby="trial-try">
        <h2 id="trial-try" className={styles.tryTitle}>
          Things to try
        </h2>
        <ol className={styles.tryList}>
          <li>
            Type a line ending with “:”. It turns bold as you type the colon, and nothing moves when
            you go to another line.
          </li>
          <li>
            Click or tap anywhere in either box, press Enter, leave the box: nothing moves except
            what you type.
          </li>
          <li>
            Press Enter a few times, then tap elsewhere: the empty lines stay the same size as the
            others.
          </li>
          <li>
            Paste a few lines with several empty lines between them: one empty line each time.
          </li>
          <li>
            Type a word wrongly and let autocorrect fix it, or pick a word from the suggestions
            above the keyboard.
          </li>
          <li>Dictate a line with the keyboard’s microphone.</li>
          <li>Select words across several lines and delete them.</li>
          <li>
            Tap a ?, then ✕: the note floats over the words and nothing moves. Then put the cursor
            on that line: no note comes.
          </li>
          <li>
            Change “mustard” to “mustrd” on the spoonful line, then leave the line: the phone’s red
            dots and Fennl’s dashes both show.
          </li>
          <li>Undo and Redo.</li>
          <li>
            On a laptop: Ctrl+B (⌘B on a Mac) makes a line a heading or plain; Alt+↑ or Alt+↓ (⌥ on
            a Mac) moves it; Alt+/ (⌥/) on a line with a ? opens its note.
          </li>
        </ol>
        <p className={styles.report}>
          If anything jumps, repeats, goes missing or feels slow, note what you typed and on which
          phone.
        </p>
      </section>
    </main>
  );
}
