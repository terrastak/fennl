import { SUPPORT_EMAIL } from "../../shared/contact";
import { useEffect, useId, useRef, useState } from "react";
import type { RecipeContent } from "../../shared/recipe";
import type { RecipeVersion } from "../../shared/versions";
import { Link } from "../router";
import type { CategoryTree } from "../categories/tree";
import type { RecipeDetail } from "../sync/dbProtocol";
import { saveChanges } from "../sync/useSync";
import {
  PART_NAMES,
  atText,
  dayText,
  diffLines,
  differingParts,
  madeAt,
  restoreVersionChanges,
  type HistoryRow,
} from "./history";
import { fieldText } from "./versions";
import { categoriesOf, type History } from "./useHistory";
import styles from "./history.module.css";

// Version history on the recipe page (G2, owner's choices 2026-12-09, mockups "Fennl: Version
// history"): History, beside Edit and Print, opens a panel listing the versions; picking one
// shows it in place of the recipe, compared with now, with Restore this version. Restoring is a
// change like any other: the version it replaced stays in the list, and Undo takes it back.

/** The time a change is made (outside components, which mustn't read the clock as they draw). */
const clock = () => Date.now();

export function HistoryPanel({
  history,
  rows,
  nowText,
  viewing,
  undo,
  onView,
  onClose,
}: {
  history: History;
  rows: HistoryRow[];
  nowText: string;
  /** The version shown in place of the recipe, if any. */
  viewing: string | null;
  /** Takes back a restore made just now, while it's offered. */
  undo: (() => void) | null;
  onView: (versionId: string | null) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.focus();
  }, []);
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      className={styles.panel}
      aria-labelledby={titleId}
      data-history-panel
    >
      <div className={styles.head}>
        <h2 id={titleId} className={styles.title}>
          History
        </h2>
        <button type="button" className={styles.close} aria-label="Close history" onClick={onClose}>
          ✕
        </button>
      </div>
      {history.failed ? (
        <p className={styles.note}>
          Fennl couldn&rsquo;t reach your account. Try again in a moment.
        </p>
      ) : history.versions === null ? (
        <p className={styles.note} aria-live="polite">
          Fetching the history…
        </p>
      ) : (
        <ol className={styles.rows} aria-label="Versions">
          <li className={styles.row} data-current={viewing === null ? "" : undefined}>
            {viewing === null ? (
              <span className={styles.when}>Now</span>
            ) : (
              <button type="button" className={styles.pick} onClick={() => onView(null)}>
                Now
              </button>
            )}
            {nowText ? (
              <span className={styles.what}>
                {nowText}
                {undo ? (
                  <>
                    {" "}
                    <button type="button" className={styles.undo} onClick={undo}>
                      Undo
                    </button>
                  </>
                ) : null}
              </span>
            ) : null}
          </li>
          {rows.map((row) => (
            <li
              key={row.version.id}
              className={styles.row}
              data-current={viewing === row.version.id ? "" : undefined}
            >
              {viewing === row.version.id ? (
                <span className={styles.when} aria-current="true">
                  {row.when}
                </span>
              ) : (
                <button
                  type="button"
                  className={styles.pick}
                  onClick={() => onView(row.version.id)}
                >
                  {row.when}
                </button>
              )}
              <span className={styles.what}>{row.what}</span>
            </li>
          ))}
        </ol>
      )}
      {history.versions && rows.length === 0 && !history.limited ? (
        <p className={styles.note}>
          Each time someone presses Done, the recipe is kept here as it was.
        </p>
      ) : null}
      {history.full && !history.limited ? (
        <p className={styles.note} data-history-full-note>
          Older versions of this recipe are no longer kept. If you need more, email{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
        </p>
      ) : null}
      {history.limited ? (
        <div className={styles.premium}>
          <p>
            On Fennl Free you can go back one change. Premium keeps earlier versions of every
            recipe, so you can see and restore them.
          </p>
          <Link href="/settings/plan">See Premium</Link>
        </div>
      ) : null}
    </aside>
  );
}

function Marked({ kind, children }: { kind: "now" | "then"; children: string }) {
  return (
    <span className={kind === "now" ? styles.now : styles.then}>
      <span className="visually-hidden">{kind === "now" ? "Now: " : "This version: "}</span>
      {children}
    </span>
  );
}

function Lines({ now, then, label }: { now: string[]; then: string[]; label: string }) {
  if (now.length === 0 && then.length === 0) return null;
  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>{label}</h2>
      <ul className={styles.lines}>
        {diffLines(now, then).map((line, i) => (
          <li key={i}>
            {line.kind === "same" ? line.text : <Marked kind={line.kind}>{line.text}</Marked>}
          </li>
        ))}
      </ul>
    </section>
  );
}

const lines = (content: RecipeContent, field: "ingredients" | "directions") =>
  content[field].map((line) => line.text).filter((text) => text.trim() !== "");

/** One version in place of the recipe, compared with now, with Restore this version. */
export function VersionView({
  detail,
  row,
  rows,
  tree,
  editable,
  onView,
  onRestored,
}: {
  detail: RecipeDetail;
  row: HistoryRow;
  rows: HistoryRow[];
  tree: CategoryTree | null;
  editable: boolean;
  onView: (versionId: string | null) => void;
  /** Restored: what takes it back. */
  onRestored: (undo: () => void) => void;
}) {
  const [working, setWorking] = useState(false);
  const [failed, setFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [row.version.id]);
  const { recipe } = detail;
  const me = detail.members[0]?.userId ?? "";
  const version = row.version;
  const then = version.snapshot.content;
  const nowCategories = categoriesOf(tree, recipe.id) ?? [];
  const at = madeAt(version);
  const now = clock();
  const index = rows.findIndex((r) => r.version.id === version.id);
  const newer = index > 0 ? rows[index - 1] : null;
  const older = rows[index + 1] ?? null;
  const all = differingParts(recipe, then, nowCategories, version.snapshot.categories);
  const parts = all.filter((p) => p !== "ingredients" && p !== "directions");
  const listsDiffer = all.length > parts.length;
  const whose = row.who === "You" ? "Your" : row.who ? `${row.who}'s` : "The";
  const day = dayText(at, now);
  const exists = (id: string) => tree?.byId.has(id) ?? false;
  const pathOf = (ids: string[] | undefined) =>
    (ids ?? [])
      .map((id) => tree?.byId.get(id)?.path)
      .filter(Boolean)
      .join(", ") || "None";

  const restore = async () => {
    setWorking(true);
    setFailed(false);
    const changes = restoreVersionChanges(
      recipe.id,
      recipe,
      nowCategories,
      version,
      exists,
      me,
      clock(),
    );
    // What takes it back: the recipe as it was a moment ago, restored the same way.
    const before: RecipeVersion = {
      ...version,
      snapshot: { content: recipe, opinion: null, categories: nowCategories },
    };
    const restoredCategories = (version.snapshot.categories ?? nowCategories).filter(exists);
    if (changes.length > 0 && !(await saveChanges(changes))) {
      setWorking(false);
      setFailed(true);
      return;
    }
    onRestored(() => {
      void saveChanges(
        restoreVersionChanges(recipe.id, then, restoredCategories, before, exists, me, clock()),
      );
    });
  };

  return (
    <div className={styles.view}>
      <button type="button" className={styles.back} onClick={() => onView(null)}>
        ← Back to the recipe
      </button>
      <h1 ref={heading} tabIndex={-1} className={styles.viewTitle}>
        {recipe.title}, as it was {day}
      </h1>
      <p className={styles.legend}>
        {whose} version from {atText(at, now)}. Where it differs from now, it&rsquo;s marked:{" "}
        <Marked kind="now">now</Marked> and <Marked kind="then">this version</Marked>.
      </p>
      <div className={styles.viewActions}>
        <button
          type="button"
          className={styles.restore}
          disabled={!editable || working}
          onClick={() => void restore()}
        >
          Restore this version
        </button>
        {newer ? (
          <button type="button" className={styles.step} onClick={() => onView(newer.version.id)}>
            Newer
          </button>
        ) : null}
        {older ? (
          <button type="button" className={styles.step} onClick={() => onView(older.version.id)}>
            Older
          </button>
        ) : null}
      </div>
      <p role="alert" className={styles.problem}>
        {failed ? "Couldn’t restore it just now. Please try again." : ""}
      </p>
      <div className={styles.compare}>
        <Lines
          label="Ingredients"
          now={lines(recipe, "ingredients")}
          then={lines(then, "ingredients")}
        />
        <Lines
          label="Directions"
          now={lines(recipe, "directions")}
          then={lines(then, "directions")}
        />
        {parts.length > 0 ? (
          <section className={`${styles.section} ${styles.wholeRow}`}>
            <h2 className={styles.sectionTitle}>
              {listsDiffer ? "Also different" : "What’s different"}
            </h2>
            <dl className={styles.parts}>
              {parts.map((part) => (
                <div key={part} className={styles.part}>
                  <dt>{PART_NAMES[part]}</dt>
                  <dd>
                    <Marked kind="now">
                      {part === "categories"
                        ? pathOf(nowCategories)
                        : fieldText(recipe, part) || "None"}
                    </Marked>{" "}
                    <Marked kind="then">
                      {part === "categories"
                        ? pathOf(version.snapshot.categories)
                        : fieldText(then, part) || "None"}
                    </Marked>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}
      </div>
    </div>
  );
}
