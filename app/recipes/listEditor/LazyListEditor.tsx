import { Component, Suspense, forwardRef, lazy, type ReactNode } from "react";
import type { ListEditorHandle, ListEditorProps } from "./ListEditor";
import styles from "./listEditor.module.css";

/**
 * The Ingredients, Directions and Notes box, loaded with the screens that use it (U28 part 2,
 * owner's choice 2026-11-29): CodeMirror is a file of its own, fetched the first time the editor
 * or a note card opens, never with the recipe list or a recipe's page. Until it arrives, the words
 * show where they will be, read-only, so nothing moves. Every screen uses this, never ListEditor
 * itself (bundle.test.ts checks).
 *
 * The file can fail to arrive: a page left open across a new release asks for the old file, which
 * is gone, and the first visit with no connection has nothing kept yet. Then the words stay shown,
 * read-only, with Reload (the editor's draft is kept on the device, so reloading loses nothing).
 */

const load = () => import("./ListEditor").then((m) => ({ default: m.ListEditor }));
// Asked once more before giving up, for a connection that dropped for a moment.
const ListEditor = lazy(() => load().catch(load));

export type { ListEditorHandle, ListEditorProps, LineLink } from "./ListEditor";

function Still({ props, failed }: { props: ListEditorProps; failed: boolean }) {
  return (
    <div
      className={styles.wrap}
      data-list={props.kind}
      data-bare={props.bare ? "" : undefined}
      aria-busy={failed ? undefined : "true"}
    >
      <div className={styles.box}>
        <div className={styles.waiting} data-placeholder={props.placeholder}>
          {props.value}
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
