import { Component, Fragment, Suspense, forwardRef, lazy, type ReactNode } from "react";
import type { ListEditorHandle, ListEditorProps } from "./ListEditor";
import { lineInfo, onlyLinked, stepNumbers } from "./lineLooks";
import styles from "./listEditor.module.css";

/**
 * The Ingredients, Directions and Notes box, loaded with the screens that use it (U28 part 2,
 * owner's choice 2026-11-29): CodeMirror is a file of its own, fetched the first time the editor
 * or a note card opens, never with the recipe list or a recipe's page. Until it arrives, the words
 * show where they will be, read-only, so nothing moves (Still: the box's margin with its step
 * numbers, its headings, linked words and its "?"s, drawn with the box's own classes, so every
 * line wraps where it will; e2e/steadyLayout.spec.ts checks). Every screen uses this, never
 * ListEditor itself (bundle.test.ts checks).
 *
 * The file can fail to arrive: a page left open across a new release asks for the old file, which
 * is gone, and the first visit with no connection has nothing kept yet. Then the words stay shown,
 * read-only, with Reload (the editor's draft is kept on the device, so reloading loses nothing).
 */

const load = () => import("./ListEditor").then((m) => ({ default: m.ListEditor }));
// Asked once more before giving up, for a connection that dropped for a moment.
const ListEditor = lazy(() => load().catch(load));

export type { ListEditorHandle, ListEditorProps, LineLink } from "./ListEditor";

/**
 * The words as the box will show them, read-only: a row for each typed line, the margin (what
 * extensions.ts's `margin` draws: Directions' step numbers) beside the line, linked words
 * underlined,
 * the margin as wide as the box's will be (its width-setter, never seen), headings bold and a "?"
 * at the end of a line Fennl can't read, as when the box isn't focused.
 */
function Still({ props, failed }: { props: ListEditorProps; failed: boolean }) {
  const { kind, value } = props;
  const lines = value.split("\n");
  const infos = lines.map((text) => lineInfo(text, kind));
  const headings = infos.map(
    (info, i) => !info.blank && (props.headingChoices?.get(i) ?? info.heading),
  );
  const linked = new Set((props.links ?? []).map((link) => link.line));
  const spans = props.wordLinks ?? [];
  const rangesOf = (i: number) =>
    spans.filter((s) => s.line === i).map((s) => [s.from, s.to] as const);
  // A line that's only a link has no number, as in the box (U49).
  const numbers =
    kind === "directions"
      ? stepNumbers(
          infos.map((info, i) => ({
            blank: info.blank,
            heading: !!headings[i] || onlyLinked(lines[i] ?? "", rangesOf(i)),
          })),
        )
      : [];
  return (
    <div
      className={styles.wrap}
      data-list={kind}
      data-bare={props.bare ? "" : undefined}
      aria-busy={failed ? undefined : "true"}
    >
      <div className={styles.box}>
        <div className={styles.still}>
          {infos.map((info, i) => {
            const text = lines[i] ?? "";
            const number = numbers[i] ?? null;
            const question = !info.blank && !headings[i] && info.gaps.length > 0;
            return (
              <Fragment key={i}>
                <Margin number={number} />
                <div className={headings[i] ? "cm-line cm-le-heading" : "cm-line"}>
                  {value === "" && props.placeholder ? (
                    <span className="cm-placeholder">{props.placeholder}</span>
                  ) : text ? (
                    <Underlined
                      text={text}
                      ranges={headings[i] ? [] : linked.has(i) ? wholeLine(text) : rangesOf(i)}
                    />
                  ) : (
                    <br />
                  )}
                  {question ? (
                    <span className="cm-le-q" aria-hidden="true">
                      ?
                    </span>
                  ) : null}
                </div>
              </Fragment>
            );
          })}
          <div className={styles.stillSpacer} aria-hidden="true">
            <Margin number={kind === "directions" ? 88 : null} />
          </div>
        </div>
      </div>
      {failed ? (
        <p className={styles.failed} role="alert">
          This box couldn’t load.{" "}
          <button
            type="button"
            className={`${styles.popButton} ${styles.popMain}`}
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
        </p>
      ) : null}
    </div>
  );
}

/** One line's place in the margin, as extensions.ts's MarginMark draws it. */
function Margin({ number }: { number: number | null }) {
  return (
    <div className="cm-le-margin" aria-hidden="true">
      <div className="cm-gutterElement">
        {number !== null ? (
          <span className="cm-le-mark">
            <span className="cm-le-num">{number}</span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** A whole line's link (before U49): its words, without the spaces at either end. */
const wholeLine = (text: string): (readonly [number, number])[] => {
  const lead = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  return end > lead ? [[lead, end]] : [];
};

/** A line's words with its linked parts underlined, as the box draws them. */
function Underlined({ text, ranges }: { text: string; ranges: (readonly [number, number])[] }) {
  if (ranges.length === 0) return <>{text}</>;
  const out: ReactNode[] = [];
  let at = 0;
  [...ranges]
    .sort((a, b) => a[0] - b[0])
    .forEach(([from, to], k) => {
      if (from < at) return;
      if (from > at) out.push(text.slice(at, from));
      out.push(
        <span key={k} className="cm-le-linked">
          {text.slice(from, to)}
        </span>,
      );
      at = to;
    });
  if (at < text.length) out.push(text.slice(at));
  return <>{out}</>;
}

/** Catches the box's file failing to load, so the rest of the screen stays. */
class LoadFailed extends Component<
  { props: ListEditorProps; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? <Still props={this.props.props} failed /> : this.props.children;
  }
}

export const LazyListEditor = forwardRef<ListEditorHandle, ListEditorProps>(
  function LazyListEditor(props, ref) {
    return (
      <LoadFailed props={props}>
        <Suspense fallback={<Still props={props} failed={false} />}>
          <ListEditor ref={ref} {...props} />
        </Suspense>
      </LoadFailed>
    );
  },
);
