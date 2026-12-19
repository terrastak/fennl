import { useEffect, useId, useState } from "react";
import {
  SERVICE_LIMITS,
  SOURCE_WORDS,
  type ProblemShow,
  type ProblemView,
  type DatabaseStatus,
  type ProblemsPage,
  type ServiceStatus,
} from "../../shared/problems";
import {
  DATABASE_PARTS,
  DATABASE_PART_WORDS,
  type DatabaseForecast,
} from "../../shared/databaseSize";
import { adminRequest } from "./api";
import styles from "./admin.module.css";

// Admin console › Records › Problems (H4, owner's choices 2026-12-09; mockup "Fennl: Problems
// page"): the services Fennl runs on, then every problem by kind, the chosen one beside the list
// with who met it and what was said, Mark fixed (it comes back, and emails, if it happens again)
// and Open in Cloudflare.

const CLOUDFLARE_ISSUES =
  "https://dash.cloudflare.com/?to=/:account/workers/services/view/fennl/production/issues";

function ago(iso: string, now: number): string {
  const minutes = Math.round((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const day = new Date(iso);
  const yesterday = new Date(now - 24 * 60 * 60_000);
  if (day.toDateString() === yesterday.toDateString()) return "Yesterday";
  return day.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function size(bytes: number): string {
  if (bytes < 1024 ** 2) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

const dollars = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;
const number = (n: number) => n.toLocaleString("en-US");

/** "+126 MB in 30 days", or why there's nothing to say yet. */
function growthWords(forecast: DatabaseForecast | null): string {
  if (!forecast) return "Growth shows after a week of daily measures";
  const change = forecast.growth30;
  return change > 0
    ? `+${size(change)} in 30 days`
    : change < 0
      ? `${size(-change)} smaller in 30 days`
      : "No change in 30 days";
}

/** "about 6 years", "about 9 months", "under a month". */
function timeLeft(months: number): string {
  if (months < 1) return "under a month";
  if (months < 24) return `about ${Math.round(months)} month${Math.round(months) === 1 ? "" : "s"}`;
  if (months > 120) return "over 10 years";
  return `about ${Math.round(months / 12)} years`;
}

/**
 * The database in detail (owner's request 2026-12-18): growth and the time left at that pace,
 * what takes the space and the largest accounts, from the newest daily measure.
 */
function DatabaseDetails({
  database,
  onOpenAccount,
}: {
  database: DatabaseStatus;
  onOpenAccount: (userId: string) => void;
}) {
  const id = useId();
  const measured = database.measured;
  const forecast = database.forecast;
  const parts = measured
    ? DATABASE_PARTS.flatMap((part) => {
        const bytes = measured.parts[part] ?? 0;
        return bytes > 0 ? [{ name: DATABASE_PART_WORDS[part], bytes }] : [];
      })
    : [];
  const counted = parts.reduce((sum, part) => sum + part.bytes, 0);
  if (measured && measured.bytes > counted) {
    parts.push({ name: DATABASE_PART_WORDS.rest, bytes: measured.bytes - counted });
  }
  const largest = Math.max(1, ...parts.map((p) => p.bytes));
  return (
    <section aria-labelledby={`${id}-title`} className={styles.databaseDetails}>
      <h3 id={`${id}-title`} className={styles.databaseTitle}>
        Database
      </h3>
      <p className={styles.databaseLead}>
        {forecast
          ? forecast.monthsLeft === null
            ? `${growthWords(forecast)}, so no end in sight at this pace.`
            : `${growthWords(forecast)}: ${timeLeft(forecast.monthsLeft)} until ${size(database.limit)} at this pace.`
          : measured
            ? "Measured each day; growth and the time left show after a week."
            : "Measured once a day; the first measure comes within the hour."}
      </p>
      {measured ? (
        <div className={styles.databaseColumns}>
          <div>
            <h4 className={styles.databaseHeading}>What takes the space</h4>
            <ul className={styles.databaseList}>
              {parts.map((part) => (
                <li key={part.name}>
                  <span>{part.name}</span>
                  <span className={styles.databaseSize}>{size(part.bytes)}</span>
                  <span className={styles.serviceBar} aria-hidden="true">
                    <span style={{ width: `${Math.max(1, (part.bytes / largest) * 100)}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className={styles.databaseHeading}>Largest accounts</h4>
            <ul className={styles.databaseList}>
              {measured.largest.map((account) => (
                <li key={account.userId}>
                  {account.name === null ? (
                    <span>An account no longer here</span>
                  ) : (
                    <button
                      type="button"
                      className={styles.linkButton}
                      onClick={() => onOpenAccount(account.userId)}
                    >
                      {account.name}
                    </button>
                  )}
                  <span className={styles.databaseSize}>
                    {size(account.bytes)} · {account.recipes.toLocaleString("en-US")}{" "}
                    {account.recipes === 1 ? "recipe" : "recipes"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
      {database.history ? (
        <HistoryWatchDetails history={database.history} onOpenAccount={onOpenAccount} />
      ) : null}
    </section>
  );
}

const dayWords = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

const recipesWord = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "recipe" : "recipes"}`;

/**
 * Version history near its limit (U66): how many recipes are full or near the plan's
 * history_versions_kept, when the next is likely to fill, and whose they are, so the owner can
 * write to them first.
 */
function HistoryWatchDetails({
  history,
  onOpenAccount,
}: {
  history: NonNullable<DatabaseStatus["history"]>;
  onOpenAccount: (userId: string) => void;
}) {
  const lead =
    history.full + history.near + history.within365 === 0
      ? "No recipe is near the limit."
      : [
          `${recipesWord(history.full)} full, ${history.near.toLocaleString("en-US")} near the limit.`,
          history.within365 > 0
            ? `${history.within30.toLocaleString("en-US")} likely full within a month and ${history.within365.toLocaleString("en-US")} within a year${
                history.soonest ? `, the next around ${dayWords(history.soonest)}` : ""
              }.`
            : "None likely to fill this year at the recent pace.",
        ].join(" ");
  return (
    <div className={styles.historyWatch} data-history-watch>
      <h4 className={styles.databaseHeading}>Version history</h4>
      <p className={styles.databaseLead}>{lead}</p>
      {history.people.length > 0 ? (
        <ul className={styles.databaseList}>
          {history.people.map((person) => (
            <li key={person.userId}>
              {person.name === null ? (
                <span>An account no longer here</span>
              ) : (
                <span className={styles.historyPerson}>
                  <button
                    type="button"
                    className={styles.linkButton}
                    onClick={() => onOpenAccount(person.userId)}
                  >
                    {person.name}
                  </button>
                  {person.email && person.email !== person.name ? (
                    <span className={styles.historyEmail}>{person.email}</span>
                  ) : null}
                </span>
              )}
              <span className={styles.databaseSize}>
                {[
                  person.full > 0 ? `${person.full} full` : null,
                  person.near > 0 ? `${person.near} near` : null,
                  person.soonest ? `next around ${dayWords(person.soonest)}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Services({
  services,
  now,
  databaseOpen,
  onDatabase,
}: {
  services: ServiceStatus;
  now: number;
  databaseOpen: boolean;
  onDatabase: () => void;
}) {
  const checked = services.site.checkedAt;
  const fresh = checked !== null && now - Date.parse(checked) < SERVICE_LIMITS.siteCheckStaleMs;
  const share =
    services.database.bytes === null ? 0 : services.database.bytes / services.database.limit;
  return (
    <section aria-label="Services" className={styles.serviceTiles}>
      <div className={styles.serviceTile}>
        <span className={styles.serviceName}>Site</span>
        <span className={styles.serviceValue} data-state={fresh ? "good" : "unknown"}>
          {fresh ? "Up" : checked ? "Not checked lately" : "Not checked yet"}
        </span>
        <span className={styles.serviceNote}>
          {checked ? `Checked ${ago(checked, now)}` : "The check runs every 15 minutes"}
        </span>
      </div>
      <button
        type="button"
        className={`${styles.serviceTile} ${styles.serviceTileButton}`}
        aria-expanded={databaseOpen}
        onClick={onDatabase}
      >
        <span className={styles.serviceName}>Database</span>
        <span className={styles.serviceValue}>
          {services.database.bytes === null ? "Not known" : size(services.database.bytes)}{" "}
          <span className={styles.serviceOf}>of {size(services.database.limit)}</span>
        </span>
        <span className={styles.serviceBar} aria-hidden="true">
          <span style={{ width: `${Math.min(100, Math.max(1, share * 100))}%` }} />
        </span>
        <span className={styles.serviceNote}>
          {services.database.forecast ? growthWords(services.database.forecast) : "Details"}
        </span>
      </button>
      <div className={styles.serviceTile}>
        <span className={styles.serviceName}>Emails today</span>
        <span className={styles.serviceValue}>
          {number(services.emails.today)}{" "}
          <span className={styles.serviceOf}>of {number(services.emails.perDay)}</span>
        </span>
        <span className={styles.serviceNote}>
          This month {number(services.emails.month)} of {number(services.emails.perMonth)}
        </span>
      </div>
      <div className={styles.serviceTile}>
        <span className={styles.serviceName}>Photos and backups</span>
        <span className={styles.serviceValue}>{size(services.storage.bytes)}</span>
        <span className={styles.serviceNote}>
          {services.storage.costCents === 0
            ? "$0 this month (10 GB free)"
            : `About $${(services.storage.costCents / 100).toFixed(2)} this month`}
        </span>
      </div>
      <div className={styles.serviceTile}>
        <span className={styles.serviceName}>AI this month</span>
        <span className={styles.serviceValue}>{dollars(services.ai.costMicroUsd)}</span>
        <span className={styles.serviceNote}>
          Alert at {dollars(services.ai.alertMicroUsd).replace(".00", "")}, pause at{" "}
          {dollars(services.ai.pauseMicroUsd).replace(".00", "")}
        </span>
      </div>
    </section>
  );
}

function stateWords(problem: ProblemView) {
  return problem.state === "new"
    ? "New"
    : problem.state === "back"
      ? "Back after a quiet day"
      : null;
}

function Detail({
  problem,
  busy,
  onFixed,
  onOpenAccount,
}: {
  problem: ProblemView;
  busy: boolean;
  onFixed: (fixed: boolean) => void;
  onOpenAccount: (userId: string) => void;
}) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-title`} className={styles.problemDetail}>
      <h2 id={`${id}-title`} className={styles.problemDetailTitle}>
        {problem.title}
      </h2>
      <dl className={styles.problemFacts}>
        <dt>First seen</dt>
        <dd>
          {when(problem.firstSeenAt)}
          {problem.emailedAt ? " (emailed)" : ""}
        </dd>
        <dt>Last seen</dt>
        <dd>{when(problem.lastSeenAt)}</dd>
        <dt>How often</dt>
        <dd>
          {number(problem.count)} time{problem.count === 1 ? "" : "s"}
          {problem.peopleCount > 0
            ? `, ${problem.peopleCount} ${problem.peopleCount === 1 ? "person" : "people"}`
            : ""}
        </dd>
        <dt>Where</dt>
        <dd>
          {SOURCE_WORDS[problem.source]}
          {problem.place ? ` · ${problem.place}` : ""}
        </dd>
        {problem.release ? (
          <>
            <dt>Release</dt>
            <dd>Since {problem.release}</dd>
          </>
        ) : null}
      </dl>
      {problem.people.length > 0 ? (
        <div className={styles.problemBlock}>
          <h3 className={styles.problemBlockTitle}>People</h3>
          <ul className={styles.problemPeople}>
            {problem.people.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => onOpenAccount(p.id)}
                >
                  {p.name || "Someone"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {problem.detail ? (
        <div className={styles.problemBlock}>
          <h3 className={styles.problemBlockTitle}>What was said</h3>
          <pre className={styles.problemCode}>{problem.detail}</pre>
        </div>
      ) : null}
      <div className={styles.row}>
        <button
          type="button"
          className={styles.button}
          disabled={busy}
          onClick={() => onFixed(problem.fixedAt === null)}
        >
          {problem.fixedAt === null ? "Mark fixed" : "Not fixed after all"}
        </button>
        {problem.source === "server" ? (
          <a href={CLOUDFLARE_ISSUES} target="_blank" rel="noreferrer">
            Open in Cloudflare
          </a>
        ) : null}
      </div>
      <p className={styles.problemNote}>
        {problem.fixedAt === null
          ? "A problem marked fixed comes back to Open, and emails you, if it happens again."
          : `Marked fixed ${when(problem.fixedAt)}.`}
      </p>
    </section>
  );
}

export function ProblemsSection({
  laptop = false,
  onOpenAccount,
  onSeen,
}: {
  laptop?: boolean;
  onOpenAccount: (userId: string) => void;
  /** After one is opened, so the left panel's count follows. */
  onSeen: () => void;
}) {
  const id = useId();
  const [show, setShow] = useState<ProblemShow>("open");
  const [days, setDays] = useState<7 | 30>(7);
  const [page, setPage] = useState<ProblemsPage | "failed" | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const [now] = useState(() => Date.now());
  const [databaseOpen, setDatabaseOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void adminRequest<ProblemsPage>(`/api/admin/problems?show=${show}&days=${days}`).then(
      (result) => {
        if (!cancelled) setPage(result.ok ? (result.body as ProblemsPage) : "failed");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [show, days, round]);

  const list = page && page !== "failed" ? page.problems : [];
  const chosen = list.find((p) => p.fingerprint === picked) ?? (laptop ? list[0] : undefined);

  const open = (problem: ProblemView) => {
    setPicked(problem.fingerprint);
    if (problem.state) {
      void adminRequest(`/api/admin/problems/${problem.fingerprint}/seen`, { method: "POST" }).then(
        () => onSeen(),
      );
    }
  };

  const markFixed = async (problem: ProblemView, fixed: boolean) => {
    setBusy(true);
    await adminRequest(`/api/admin/problems/${problem.fingerprint}/fixed`, { body: { fixed } });
    setBusy(false);
    onSeen();
    setRound((n) => n + 1);
  };

  const title = "Problems";
  const lede =
    "Every error from the server and from people’s browsers, grouped by kind. You’re emailed when a kind first appears, when it comes back after a quiet day, and on a burst of 20 in an hour.";

  const controls = (
    <div className={styles.problemControls}>
      <div role="group" aria-label="Show" className={styles.row}>
        {(
          [
            ["open", "Open"],
            ["fixed", "Marked fixed"],
            ["all", "All"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={styles.problemFilter}
            aria-pressed={show === value}
            onClick={() => {
              setShow(value);
              setPicked(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <label htmlFor={`${id}-days`} className={styles.problemPeriodLabel}>
        Period
      </label>
      <select
        id={`${id}-days`}
        value={days}
        onChange={(e) => setDays(e.target.value === "30" ? 30 : 7)}
      >
        <option value={7}>Last 7 days</option>
        <option value={30}>Last 30 days</option>
      </select>
    </div>
  );

  const rows = (
    <section aria-label="Problems by kind" className={styles.problemList}>
      {list.length === 0 ? (
        <p className={styles.boxNote}>
          {show === "open"
            ? "No open problems."
            : show === "fixed"
              ? "None marked fixed."
              : "None."}
        </p>
      ) : (
        <ul>
          {list.map((p) => (
            <li key={p.fingerprint}>
              <button
                type="button"
                className={styles.problemRow}
                aria-pressed={chosen?.fingerprint === p.fingerprint}
                onClick={() => open(p)}
              >
                <span className={styles.problemRowMain}>
                  <span className={styles.problemRowTitle}>{p.title}</span>
                  <span className={styles.problemRowWhere}>
                    {SOURCE_WORDS[p.source]}
                    {stateWords(p) ? (
                      <>
                        {" · "}
                        <span className={styles.problemState}>{stateWords(p)}</span>
                      </>
                    ) : null}
                  </span>
                </span>
                <span className={styles.problemRowCount}>
                  {number(p.recent)}
                  <span className="visually-hidden"> times in the period</span>
                </span>
                <span className={styles.problemRowSeen}>{ago(p.lastSeenAt, now)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  const body =
    page === null ? (
      <p role="status">Loading…</p>
    ) : page === "failed" ? (
      <p role="alert" className={styles.error}>
        That didn’t load. Try again.
      </p>
    ) : (
      <>
        <Services
          services={page.services}
          now={now}
          databaseOpen={databaseOpen}
          onDatabase={() => setDatabaseOpen((open) => !open)}
        />
        {databaseOpen ? (
          <DatabaseDetails database={page.services.database} onOpenAccount={onOpenAccount} />
        ) : null}
        {controls}
        <div className={styles.problemGrid}>
          {rows}
          {chosen ? (
            <Detail
              problem={chosen}
              busy={busy}
              onFixed={(fixed) => void markFixed(chosen, fixed)}
              onOpenAccount={onOpenAccount}
            />
          ) : null}
        </div>
      </>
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
        {body}
      </section>
    );
  }
  return (
    <section className={styles.card} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      <p className={styles.muted}>{lede}</p>
      {body}
    </section>
  );
}
