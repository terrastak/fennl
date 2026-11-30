import { useEffect, useId, useRef, useState } from "react";
import {
  GAP_REASON_WORDS,
  type ReadingGapGroup,
  type ReadingGapsView,
} from "../../shared/readingRecord";
import { AdminIcon } from "./AdminIcon";
import { PERIODS } from "./accountView";
import { adminRequest } from "./api";
import styles from "./admin.module.css";

// Admin console › Records › What Fennl can't read (U28, owner's choice 7 of part 2): the wordings
// Fennl underlined in recipes saved or imported, grouped with their numbers as N, the most seen
// first, with Mark fixed. "Back after a fix" when a way of writing marked fixed is seen again from
// a newer release.

const LISTS = { ingredients: "Ingredients", directions: "Directions" } as const;

const day = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString(undefined, { dateStyle: "medium" });

/** What a row is called to a screen reader: its commonest wording. */
const nameOf = (group: ReadingGapGroup) => group.examples[0] ?? group.pattern;

function Status({
  group,
  laptop,
  busy,
  onMark,
}: {
  group: ReadingGapGroup;
  laptop: boolean;
  busy: boolean;
  onMark: (fixed: boolean) => void;
}) {
  const button = (label: string, fixed: boolean) => (
    <button
      type="button"
      className={laptop ? styles.quiet : styles.linkButton}
      aria-label={`${label}: ${nameOf(group)}`}
      disabled={busy}
      onClick={() => onMark(fixed)}
    >
      {label}
    </button>
  );
  if (!group.fixed) return <div className={styles.gapStatus}>{button("Mark fixed", true)}</div>;
  const marked = `Marked fixed ${day(group.fixed.at)}`;
  if (group.backAfterFix) {
    return (
      <div className={styles.gapStatus}>
        <span className={`${styles.tag} ${styles.tagAct}`}>Back after a fix</span>
        <span className={styles.since}>{marked}</span>
        {button("Mark fixed again", true)}
      </div>
    );
  }
  return (
    <div className={styles.gapStatus}>
      <span className={`${styles.tag} ${styles.tagFine}`}>
        <AdminIcon name="check" />
        Fixed
      </span>
      <span className={styles.since}>{day(group.fixed.at)}</span>
      {button("Mark not fixed", false)}
    </div>
  );
}

function GapTable({
  view,
  laptop,
  busy,
  onMark,
}: {
  view: ReadingGapsView;
  laptop: boolean;
  busy: string | null;
  onMark: (group: ReadingGapGroup, fixed: boolean) => void;
}) {
  if (!laptop) {
    // A phone: one item a wording, its facts on a line under it (a table is too narrow).
    return (
      <ul className={styles.gapList}>
        {view.groups.map((group) => {
          const [first, ...others] = group.examples;
          return (
            <li key={group.pattern} data-pattern={group.pattern}>
              <span className={styles.gapWording}>{first ?? group.pattern}</span>
              {others.length > 0 ? (
                <span className={styles.gapOthers}>Also: {others.join(" · ")}</span>
              ) : null}
              <span className={styles.gapFacts}>
                {[
                  group.reasons.map((r) => GAP_REASON_WORDS[r] ?? r).join(", "),
                  group.lists.map((l) => LISTS[l] ?? l).join(", "),
                  `${group.count} ${group.count === 1 ? "time" : "times"}`,
                  group.lastDay ? `last ${day(group.lastDay)}` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <Status
                group={group}
                laptop={false}
                busy={busy === group.pattern}
                onMark={(fixed) => onMark(group, fixed)}
              />
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <div className={`${styles.tableWrap} ${styles.tableBox}`}>
      <table className={`${styles.table} ${styles.gapTable}`}>
        <thead>
          <tr>
            <th scope="col">Wording</th>
            <th scope="col">Why</th>
            <th scope="col">In</th>
            <th scope="col" className={styles.figure}>
              Times seen
            </th>
            <th scope="col">Last seen</th>
            <th scope="col">Fixed</th>
          </tr>
        </thead>
        <tbody>
          {view.groups.map((group) => {
            const [first, ...others] = group.examples;
            return (
              <tr key={group.pattern} data-pattern={group.pattern}>
                <td>
                  <span className={styles.gapWording}>{first ?? group.pattern}</span>
                  {others.length > 0 ? (
                    <span className={styles.gapOthers}>Also: {others.join(" · ")}</span>
                  ) : null}
                </td>
                <td>{group.reasons.map((r) => GAP_REASON_WORDS[r] ?? r).join(", ")}</td>
                <td>{group.lists.map((l) => LISTS[l] ?? l).join(", ")}</td>
                <td className={styles.figure}>{group.count}</td>
                <td>
                  {group.lastDay ? day(group.lastDay) : ""}
                  {group.releases.length > 0 ? (
                    <span className={styles.gapOthers}>
                      {group.releases.length === 1 ? "Release" : "Releases"}{" "}
                      {group.releases.join(", ")}
                    </span>
                  ) : null}
                </td>
                <td>
                  <Status
                    group={group}
                    laptop
                    busy={busy === group.pattern}
                    onMark={(fixed) => onMark(group, fixed)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ReadingGapsSection({ laptop = false }: { laptop?: boolean }) {
  const id = useId();
  const [days, setDays] = useState<number | null>(30);
  // Kept with the period it is for, so a new period shows Loading… until its list comes; a null
  // view is a list that didn't load.
  const [loaded, setLoaded] = useState<{ query: string; view: ReadingGapsView | null } | null>(
    null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Said to a screen reader after marking, as the row moves.
  const [said, setSaid] = useState("");
  // The row whose button keeps the focus once the list comes back.
  const refocus = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const query = days === null ? "" : `?days=${days}`;
  const current = loaded?.query === query ? loaded : null;
  const view = current?.view ?? null;

  useEffect(() => {
    let cancelled = false;
    void adminRequest<ReadingGapsView>(`/api/admin/reading-gaps${query}`).then((result) => {
      if (cancelled) return;
      setLoaded({ query, view: result.ok ? (result.body as ReadingGapsView) : null });
    });
    return () => {
      cancelled = true;
    };
  }, [query]);

  useEffect(() => {
    const pattern = refocus.current;
    if (pattern === null || !view) return;
    refocus.current = null;
    const row = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-pattern]") ?? [])].find(
      (el) => el.dataset.pattern === pattern,
    );
    row?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [view]);

  const pickPeriod = (next: number | null) => {
    setError(null);
    setDays(next);
  };

  const mark = async (group: ReadingGapGroup, fixed: boolean) => {
    setBusy(group.pattern);
    setError(null);
    const result = await adminRequest<ReadingGapsView>(`/api/admin/reading-gaps/fixed${query}`, {
      method: fixed ? "POST" : "DELETE",
      body: { pattern: group.pattern },
    });
    setBusy(null);
    if (result.ok) {
      refocus.current = group.pattern;
      setSaid(`${fixed ? "Marked fixed" : "Marked not fixed"}: ${nameOf(group)}`);
      setLoaded({ query, view: result.body as ReadingGapsView });
    } else setError("That didn’t save. Try again.");
  };

  const title = "What Fennl can’t read";
  const lede =
    "Wordings Fennl couldn’t read in recipes saved or imported, the most seen first. The same wording with other numbers counts as one. Kept a year, never with who wrote them.";
  const shownError = current && !current.view ? "That didn’t load. Try again." : error;
  const errorLine = shownError ? (
    <p role="alert" className={styles.error}>
      {shownError}
    </p>
  ) : null;
  const saidLine = (
    <p role="status" className="visually-hidden">
      {said}
    </p>
  );
  const emptyText = days === null ? "Nothing yet." : "Nothing in this period.";
  const body =
    current === null ? (
      <p role="status" className={laptop ? styles.boxNote : undefined}>
        Loading…
      </p>
    ) : view === null ? null : view.groups.length === 0 ? (
      <p className={laptop ? styles.boxNote : styles.muted}>{emptyText}</p>
    ) : (
      <div ref={listRef}>
        <GapTable
          view={view}
          laptop={laptop}
          busy={busy}
          onMark={(group, fixed) => void mark(group, fixed)}
        />
        {view.more ? (
          <p className={laptop ? `${styles.hint} ${styles.underBox}` : styles.hint}>
            Only the {view.groups.length} most seen are shown.
          </p>
        ) : null}
      </div>
    );

  if (laptop) {
    return (
      <section className={styles.page} aria-labelledby={`${id}-title`}>
        <header className={styles.pageHead}>
          <h2 id={`${id}-title`} className={styles.pageTitle}>
            {title}
          </h2>
          <p className={styles.pageLede}>{lede}</p>
        </header>
        <div className={styles.gapTools}>
          <label className={styles.periodPick} htmlFor={`${id}-period`}>
            Period
            <select
              id={`${id}-period`}
              value={days === null ? "all" : String(days)}
              onChange={(e) => pickPeriod(e.target.value === "all" ? null : Number(e.target.value))}
            >
              {PERIODS.map((p) => (
                <option key={p.label} value={p.days === null ? "all" : String(p.days)}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {errorLine}
        {body}
        {saidLine}
      </section>
    );
  }
  return (
    <section className={styles.card} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      <p className={styles.muted}>{lede}</p>
      <div className={styles.period} role="group" aria-labelledby={`${id}-period`}>
        <span id={`${id}-period`} className={styles.periodLabel}>
          Period
        </span>
        {PERIODS.map((p) => (
          <button
            key={p.label}
            type="button"
            className={styles.seg}
            aria-pressed={days === p.days}
            onClick={() => pickPeriod(p.days)}
          >
            {p.label}
          </button>
        ))}
      </div>
      {errorLine}
      {body}
      {saidLine}
    </section>
  );
}
