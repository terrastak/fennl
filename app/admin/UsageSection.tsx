import { useEffect, useId, useState } from "react";
import { FEATURE_WORDS, RECIPE_WAYS, type UsagePage } from "../../shared/usage";
import { adminRequest } from "./api";
import styles from "./admin.module.css";

// Admin console › Records › Usage (H4, owner's choices 2026-12-09; mockup "Fennl: Problems page",
// board 3): how much Fennl is used, from totals, never who.

const number = (n: number) => n.toLocaleString("en-US");

function size(bytes: number): string {
  if (bytes < 1024 ** 3) return `${Math.max(0, Math.round(bytes / 1024 ** 2))} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

const shortDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

/** People each day as a line, the latest day marked. */
function DailyChart({ daily, days }: { daily: UsagePage["daily"]; days: number }) {
  const W = 940;
  const H = 210;
  const left = 40;
  const right = 920;
  const top = 10;
  const bottom = 180;
  const most = Math.max(4, ...daily.map((d) => d.people));
  const step = most <= 10 ? 2 : most <= 40 ? 10 : most <= 200 ? 50 : 100;
  const ceiling = Math.ceil(most / step) * step;
  const ticks = Array.from({ length: ceiling / step + 1 }, (_, i) => i * step);
  const x = (i: number) =>
    daily.length <= 1 ? right : left + (i * (right - left)) / (daily.length - 1);
  const y = (n: number) => bottom - (n / ceiling) * (bottom - top);
  const path = daily
    .map((d, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(d.people).toFixed(1)}`)
    .join(" ");
  const labelAt = [
    0,
    Math.round((daily.length - 1) / 4),
    Math.round((daily.length - 1) / 2),
    Math.round((3 * (daily.length - 1)) / 4),
    daily.length - 1,
  ];
  const last = daily.at(-1);
  const first = daily[0];
  const summary =
    first && last
      ? `People using Fennl each day, from ${number(first.people)} on ${shortDay(first.day)} to ${number(last.people)} on ${shortDay(last.day)}`
      : "People using Fennl each day";
  return (
    <section aria-label="People using Fennl each day" className={styles.usageChart}>
      <h3 className={styles.usageChartTitle}>People using Fennl each day, last {days} days</h3>
      {daily.length === 0 ? (
        <p className={styles.muted}>
          Each day is added once it’s over, so the line starts tomorrow.
        </p>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={summary}>
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={left}
                x2={right}
                y1={y(t)}
                y2={y(t)}
                className={t === 0 ? styles.usageAxis : styles.usageGrid}
              />
              <text x={left - 10} y={y(t) + 4} textAnchor="end" className={styles.usageTick}>
                {number(t)}
              </text>
            </g>
          ))}
          {[...new Set(labelAt)].map((i) => {
            const d = daily[i];
            if (!d) return null;
            return (
              <text
                key={d.day}
                x={Math.min(Math.max(x(i), left + 20), right - 20)}
                y={H - 8}
                textAnchor="middle"
                className={styles.usageTick}
              >
                {shortDay(d.day)}
              </text>
            );
          })}
          <path d={path} className={styles.usageLine} />
          {last ? (
            <circle
              cx={x(daily.length - 1)}
              cy={y(last.people)}
              r="4"
              className={styles.usageDot}
            />
          ) : null}
        </svg>
      )}
    </section>
  );
}

export function UsageSection({ laptop = false }: { laptop?: boolean }) {
  const id = useId();
  const [days, setDays] = useState<30 | 90>(30);
  const [page, setPage] = useState<UsagePage | "failed" | null>(null);

  useEffect(() => {
    let cancelled = false;
    void adminRequest<UsagePage>(`/api/admin/usage?days=${days}`).then((result) => {
      if (!cancelled) setPage(result.ok ? (result.body as UsagePage) : "failed");
    });
    return () => {
      cancelled = true;
    };
  }, [days]);

  const title = "Usage";
  const lede = "Totals for each day, never who. Counted each night.";
  const period = (
    <div className={styles.usagePeriod}>
      <label htmlFor={`${id}-days`}>Period</label>
      <select
        id={`${id}-days`}
        value={days}
        onChange={(e) => setDays(e.target.value === "90" ? 90 : 30)}
      >
        <option value={30}>Last 30 days</option>
        <option value={90}>Last 90 days</option>
      </select>
    </div>
  );

  let body;
  if (page === null) body = <p role="status">Loading…</p>;
  else if (page === "failed") {
    body = (
      <p role="alert" className={styles.error}>
        That didn’t load. Try again.
      </p>
    );
  } else {
    const p = page;
    const added = p.recipesAdded.reduce((sum, r) => sum + r.count, 0);
    const mostUsed = Math.max(1, ...p.features.map((f) => f.count));
    const devices = p.devices.phone + p.devices.computer + p.devices.tablet;
    const share = (n: number) => (devices === 0 ? 0 : Math.round((n / devices) * 100));
    body = (
      <>
        <section aria-label="At a glance" className={styles.usageTiles}>
          <div className={styles.serviceTile}>
            <span className={styles.serviceName}>People today</span>
            <span className={styles.usageNumber}>{number(p.people.today)}</span>
          </div>
          <div className={styles.serviceTile}>
            <span className={styles.serviceName}>Last 7 days</span>
            <span className={styles.usageNumber}>{number(p.people.week)}</span>
          </div>
          <div className={styles.serviceTile}>
            <span className={styles.serviceName}>Last 30 days</span>
            <span className={styles.usageNumber}>
              {number(p.people.month)}{" "}
              <span className={styles.serviceOf}>of {number(p.people.accounts)} accounts</span>
            </span>
          </div>
          <div className={styles.serviceTile}>
            <span className={styles.serviceName}>New accounts</span>
            <span className={styles.usageNumber}>
              {number(p.newAccounts.count)}{" "}
              <span className={styles.serviceOf}>{number(p.newAccounts.withCode)} with a code</span>
            </span>
          </div>
          <div className={styles.serviceTile}>
            <span className={styles.serviceName}>Coming back</span>
            <span className={styles.usageNumber}>
              {p.comingBack.signedUp === 0
                ? "None yet"
                : `${number(p.comingBack.cameBack)} of ${number(p.comingBack.signedUp)}`}
            </span>
            <span className={styles.serviceNote}>
              who signed up the week before last used it last week
            </span>
          </div>
        </section>
        <DailyChart daily={p.daily} days={p.days} />
        <div className={styles.usagePanels}>
          <section aria-label="Recipes added" className={styles.usagePanel}>
            <h3 className={styles.usagePanelTitle}>Recipes added: {number(added)}</h3>
            <dl className={styles.usageList}>
              {RECIPE_WAYS.map((w) => (
                <div key={w.way}>
                  <dt>{w.words}</dt>
                  <dd>{number(p.recipesAdded.find((r) => r.way === w.way)?.count ?? 0)}</dd>
                </div>
              ))}
            </dl>
            <dl className={`${styles.usageList} ${styles.usageListQuiet}`}>
              <div>
                <dt>Imports that failed</dt>
                <dd>{number(p.importsFailed)}</dd>
              </div>
              <div>
                <dt>AI imports</dt>
                <dd>
                  {number(p.ai.imports)}, about ${(p.ai.costMicroUsd / 1_000_000).toFixed(2)}
                </dd>
              </div>
            </dl>
          </section>
          <section aria-label="Features used" className={styles.usagePanel}>
            <h3 className={styles.usagePanelTitle}>Features used</h3>
            <dl className={styles.usageBars}>
              {[...p.features]
                .sort((a, b) => b.count - a.count)
                .map((f) => (
                  <div key={f.feature}>
                    <dt>{FEATURE_WORDS[f.feature]}</dt>
                    <dd>
                      <span className={styles.usageBar} aria-hidden="true">
                        <span
                          style={{
                            width: `${(f.count / mostUsed) * 100}%`,
                            minWidth: f.count > 0 ? 2 : 0,
                          }}
                        />
                      </span>
                      <span className={styles.usageBarCount}>{number(f.count)}</span>
                    </dd>
                  </div>
                ))}
            </dl>
            <p className={styles.problemNote}>Times each was used in the period.</p>
          </section>
          <section aria-label="Accounts and totals" className={styles.usagePanel}>
            <h3 className={styles.usagePanelTitle}>Accounts and totals</h3>
            <dl className={styles.usageList}>
              <div>
                <dt>Free</dt>
                <dd>{number(p.plans.free)}</dd>
              </div>
              <div>
                <dt>Premium, not in a family</dt>
                <dd>{number(p.plans.individual)}</dd>
              </div>
              <div>
                <dt>Families</dt>
                <dd>
                  {number(p.plans.families)}, with {number(p.plans.familyPeople)} people
                </dd>
              </div>
            </dl>
            <dl className={`${styles.usageList} ${styles.usageListRule}`}>
              <div>
                <dt>Recipes, all accounts</dt>
                <dd>{number(p.totals.recipes)}</dd>
              </div>
              <div>
                <dt>Photos</dt>
                <dd>
                  {number(p.totals.photos)}, {size(p.totals.storageBytes)}
                </dd>
              </div>
            </dl>
            <p className={styles.usageDevices}>
              Devices: Phone {share(p.devices.phone)}% · Computer {share(p.devices.computer)}% ·
              Tablet {share(p.devices.tablet)}%
            </p>
          </section>
        </div>
      </>
    );
  }

  if (laptop) {
    return (
      <section className={styles.page} aria-labelledby={`${id}-title`}>
        <header className={`${styles.pageHead} ${styles.usageHead}`}>
          <div>
            <h2 id={`${id}-title`} className={styles.pageTitle}>
              {title}
            </h2>
            <p className={styles.pageLede}>{lede}</p>
          </div>
          {period}
        </header>
        {body}
      </section>
    );
  }
  return (
    <section className={styles.card} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      <p className={styles.muted}>{lede}</p>
      {period}
      {body}
    </section>
  );
}
