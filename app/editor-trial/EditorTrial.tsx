import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ListKind } from "../../shared/recipeLines";
import { wouldLoop } from "../../shared/subRecipes";
import type { CursorState } from "../recipes/listEditor/extensions";
import { ListEditor, type LineLink, type ListEditorHandle } from "../recipes/listEditor/ListEditor";
import { EXAMPLE, POT_PIE_ID, TRIAL_RECIPE_LINKS, TRIAL_RECIPES, trialCover } from "./example";
import { TrialSession, type TrialState } from "./trialSession";
import styles from "./editorTrial.module.css";

// The editor test page (U28, /editor-trial, owner's choice 2026-11-29): the new Ingredients,
// Directions and Notes boxes, on CodeMirror, to try on an iPhone and an Android phone (typing,
// autocorrect, dictation, selecting) before they go into the recipe editor. No sign-in; nothing
// is saved or sent anywhere.

/** Never the pot pie itself, or a recipe that already uses it (the Gravy): no loops. */
const canLinkTo = (id: string) =>
  !wouldLoop(POT_PIE_ID, id, (rid) => TRIAL_RECIPE_LINKS[rid] ?? []);

function ListBox({
  kind,
  label,
  session,
  list,
  onOpenLink,
}: {
  kind: ListKind;
  label: string;
  session: TrialSession;
  list: TrialState["ingredients"];
  onOpenLink: (recipeId: string) => void;
}) {
  const box = useRef<ListEditorHandle>(null);
  const [cursor, setCursor] = useState<CursorState | null>(null);
  const links: readonly LineLink[] = list.links;
  const id = `trial-${kind}`;
  return (
    // The words as the session holds them, every blank line included, for the page's tests.
    <section className={styles.list} aria-labelledby={id} data-text={list.text}>
      <div className={styles.listHead}>
        <h2 id={id} className={styles.listLabel}>
          {label}
        </h2>
        <div className={styles.listTools}>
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
          <button
            type="button"
            className={styles.tool}
            aria-haspopup="dialog"
            disabled={!cursor || cursor.blank || cursor.heading}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => box.current?.link()}
          >
            Link a recipe
          </button>
        </div>
      </div>
      <ListEditor
        ref={box}
        kind={kind}
        label={label}
        value={list.text}
        onChange={(next, apart) => session.setText(kind, next, apart)}
        onUndo={() => session.undo()}
        onRedo={() => session.redo()}
        headingChoices={list.choices}
        onHeadingChange={(line, heading) => session.setHeading(kind, line, heading)}
        links={links}
        recipes={TRIAL_RECIPES}
        coverSrc={trialCover}
        canLinkTo={canLinkTo}
        onLink={(line, recipeId) => session.setLink(kind, line, recipeId)}
        onOpenLink={onOpenLink}
        // Known once the box has been typed in, as in the recipe editor.
        onCursor={(next) => setCursor((was) => (was || next.focused ? next : null))}
      />
    </section>
  );
}

export function EditorTrial() {
  const [session] = useState(() => new TrialSession(EXAMPLE));
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  // Open in a link's menu: on this page, only says where it would go (a moment, taking no space).
  const [opened, setOpened] = useState("");
  useEffect(() => {
    if (!opened) return;
    const t = setTimeout(() => setOpened(""), 4000);
    return () => clearTimeout(t);
  }, [opened]);
  const onOpenLink = (id: string) => {
    const title = TRIAL_RECIPES.find((r) => r.id === id)?.title ?? "the recipe";
    setOpened(`In the recipe editor, Open goes to ${title}.`);
  };

  return (
    <main className={styles.page}>
      <h1 className={styles.title}>Editor test</h1>
      <p className={styles.lead}>
        The new Ingredients, Directions and Notes boxes. Nothing is saved.
      </p>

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
          list={state.ingredients}
          onOpenLink={onOpenLink}
        />
        <ListBox
          kind="directions"
          label="Directions"
          session={session}
          list={state.directions}
          onOpenLink={onOpenLink}
        />
      </div>

      <section className={styles.notes} aria-labelledby="trial-notes" data-text={state.notes.text}>
        <h2 id="trial-notes" className={styles.listLabel}>
          Notes
        </h2>
        <ListEditor
          kind="notes"
          label="Notes"
          value={state.notes.text}
          onChange={(next, apart) => session.setText("notes", next, apart)}
          onUndo={() => session.undo()}
          onRedo={() => session.redo()}
        />
      </section>

      <p className={styles.opened} role="status">
        {opened}
      </p>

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
            Click or tap anywhere in any box, press Enter, leave the box: nothing moves except what
            you type.
          </li>
          <li>
            Press Enter a few times, then tap elsewhere: the empty lines stay the same size as the
            others.
          </li>
          <li>
            Paste a few lines with several empty lines between them: one empty line each time in
            Ingredients and Directions; Notes keep them as pasted.
          </li>
          <li>
            Type a word wrongly and let autocorrect fix it, or pick a word from the suggestions
            above the keyboard.
          </li>
          <li>Dictate a line with the keyboard’s microphone.</li>
          <li>Select words across several lines and delete them.</li>
          <li>
            Tap the ? in Directions: the note floats over the words and nothing moves. Tap its
            suggested change: the time is fixed and the ? goes. Undo puts it back.
          </li>
          <li>
            Tap the link mark beside “Flaky Pie Crust”: the recipe it links to, as the recipe box
            shows it, with Open, Change… or Unlink. Tap Change… and type “crust”: there are two
            Flaky Pie Crusts, Brian’s and Sarah’s; choose the other one. Type “galette” for a long
            name and category. Put the cursor on another line and tap Link a recipe.
          </li>
          <li>
            Change “chill” to “chil” on the line with the ?, then leave the line: the phone’s red
            dots and Fennl’s dashes both show.
          </li>
          <li>Undo and Redo.</li>
          <li>
            On a laptop: Ctrl+B (⌘B on a Mac) makes a line a heading or plain; Alt+↑ or Alt+↓ (⌥ on
            a Mac) moves it; Alt+/ (⌥/) on a line with a ? opens its note, and Tab reaches its
            suggested change.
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
