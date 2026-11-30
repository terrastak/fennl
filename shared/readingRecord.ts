import { GAP_REASONS, readingGaps, type GapReason, type ReadingGap } from "./readingGaps";

/**
 * The record of what Fennl can't read (U28, owner's choice 7 of part 2, 2026-11-29): the words
 * the editor underlines, with up to three words either side (at most 60 characters), the same
 * with every number as N (to group them), why, and which list. Never who wrote it, their
 * household or the recipe. Sent on Done or an import, each wording at most once a day a device;
 * kept a year (worker/readingGaps/). Pure: the app and the server both use it.
 */

/** Which list a line is in. */
export type GapList = "ingredients" | "directions";
export const GAP_LISTS: readonly GapList[] = ["ingredients", "directions"];

/** A wording is at most this long. */
export const WORDING_MAX = 60;
/** At most this many words either side of the part Fennl couldn't read. */
const WORDS_AROUND = 3;
/** At most this many wordings in one report. */
export const REPORT_MAX = 50;
/** A release is a short commit id, or "dev". */
export const RELEASE_MAX = 40;
/** The record is kept this many days, then removed by the hourly job. */
export const READING_GAP_DAYS = 365;

/** One wording Fennl couldn't read, as the app sends it. */
export interface GapRecord {
  wording: string;
  reason: GapReason;
  list: GapList;
}

/** POST /api/reading-gaps. */
export interface ReadingGapReport {
  release: string;
  gaps: GapRecord[];
}

/** The text cut to at most `max` UTF-16 units, never through a character (an emoji). */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  let out = "";
  for (const ch of text) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out;
}

/**
 * The words kept for a gap: the part underlined (widened to whole words), then a word before and
 * a word after, up to three each side, while the whole stays within 60 characters. Runs of
 * spaces become one. A part longer than 60 characters is cut.
 */
export function gapWording(line: string, gap: Pick<ReadingGap, "start" | "end">): string {
  let start = gap.start;
  let end = gap.end;
  while (start > 0 && !/\s/u.test(line[start - 1] ?? "")) start--;
  while (end < line.length && !/\s/u.test(line[end] ?? "")) end++;
  const squeeze = (s: string) => s.replace(/\s+/gu, " ").trim();
  const core = squeeze(line.slice(start, end));
  if (core.length > WORDING_MAX) {
    return cut(squeeze(line.slice(gap.start, gap.end)), WORDING_MAX).trim();
  }
  const before = squeeze(line.slice(0, start)).split(" ").filter(Boolean);
  const after = squeeze(line.slice(end)).split(" ").filter(Boolean);
  let wording = core;
  let leftOpen = true;
  let rightOpen = true;
  for (let i = 0; i < WORDS_AROUND; i++) {
    const left = leftOpen ? before[before.length - 1 - i] : undefined;
    if (left !== undefined && wording.length + 1 + left.length <= WORDING_MAX) {
      wording = `${left} ${wording}`;
    } else leftOpen = false;
    const right = rightOpen ? after[i] : undefined;
    if (right !== undefined && wording.length + 1 + right.length <= WORDING_MAX) {
      wording = `${wording} ${right}`;
    } else rightOpen = false;
  }
  return wording;
}

/**
 * Every number: digits with decimals or thousands, a fraction ("1/2", "1⁄2"), a mixed number
 * ("1 1/2", "1½", "1¹⁄₂"), and the vulgar fractions on their own ("½").
 */
const NUMBER =
  /(?:\d+(?:[.,]\d+)*(?:[ \t]+\d+[ \t]*[/⁄][ \t]*\d+|[ \t]*[/⁄][ \t]*\d+)?|[¼-¾⅐-⅞]|[⁰¹²³⁴-⁹]+⁄[₀-₉]+)(?:[ \t]*[¼-¾⅐-⅞]|[⁰¹²³⁴-⁹]+⁄[₀-₉]+)?/gu;

/**
 * A wording with every number as N, in small letters, so the same way of writing groups together
 * whatever the recipe's numbers ("2 heaping tablespoons" and "1 heaping tablespoon" are "N
 * heaping tablespoon(s)"; "2 to 2 1/2 hours" is "N to N hours").
 */
export function gapPattern(wording: string): string {
  return wording.replace(/\s+/gu, " ").trim().toLowerCase().replace(NUMBER, "N");
}

/** Lines as stored: headings and blank lines are never read, so never recorded. */
interface Line {
  text: string;
  heading?: boolean;
}

/** The wordings Fennl couldn't read in a list's lines, each once. */
export function gapRecords(lines: readonly Line[], list: GapList): GapRecord[] {
  const out = new Map<string, GapRecord>();
  for (const line of lines) {
    if (line.heading || !line.text.trim()) continue;
    for (const gap of readingGaps(line.text, list === "directions" ? "step" : "ingredient")) {
      const wording = gapWording(line.text, gap);
      if (!wording) continue;
      const record: GapRecord = { wording, reason: gap.reason, list };
      out.set(gapKey(record), record);
    }
  }
  return [...out.values()];
}

/** What makes a wording the same one, for "at most once a day". */
export const gapKey = (r: GapRecord): string => `${r.list}\u0000${r.reason}\u0000${r.wording}`;

const isGapReason = (value: unknown): value is GapReason =>
  typeof value === "string" && (GAP_REASONS as readonly string[]).includes(value);
const isGapList = (value: unknown): value is GapList =>
  typeof value === "string" && (GAP_LISTS as readonly string[]).includes(value);

/** A report the server accepts: 1 to 50 wordings, each within its limits. */
export function isReadingGapReport(value: unknown): value is ReadingGapReport {
  if (!value || typeof value !== "object") return false;
  const { release, gaps } = value as { release?: unknown; gaps?: unknown };
  if (typeof release !== "string" || !/^[\w.-]{1,40}$/u.test(release)) return false;
  if (!Array.isArray(gaps) || gaps.length === 0 || gaps.length > REPORT_MAX) return false;
  return gaps.every((g: unknown) => {
    if (!g || typeof g !== "object") return false;
    const { wording, reason, list } = g as Record<string, unknown>;
    return (
      typeof wording === "string" &&
      wording.trim().length > 0 &&
      wording.length <= WORDING_MAX &&
      isGapReason(reason) &&
      isGapList(list)
    );
  });
}

/** The day, in UTC, as the record keeps it: "2026-11-30". */
export const gapDay = (now: number): string => new Date(now).toISOString().slice(0, 10);

/** Why, in words, for the admin console. */
export const GAP_REASON_WORDS: Record<GapReason, string> = {
  "amount-unread": "Amount not read",
  "unit-unknown": "Unit not known",
  "word-between": "Word between number and unit",
  "time-unread": "Time not read",
  "number-form": "Number written in an odd way",
  "amount-in-words-unread": "Amount in words not read",
  "time-in-words-unread": "Time in words not read",
  "no-amount": "Number but no amount",
  "amount-misread": "Amount the words contradict",
  "time-misread": "Time the words contradict",
};

/** One way of writing, in GET /api/admin/reading-gaps. */
export interface ReadingGapGroup {
  pattern: string;
  /** The wordings seen most, at most 3, the commonest first. */
  examples: string[];
  reasons: GapReason[];
  lists: GapList[];
  /** Times seen in the period (each device at most once a day). */
  count: number;
  /** The releases it was seen from in the period, at most 5. */
  releases: string[];
  /** The first and last day it was seen in the year kept. */
  firstDay: string;
  lastDay: string;
  /** Marked fixed: when, and the release live then. */
  fixed: { at: string; release: string } | null;
  /**
   * Seen on a day after it was marked fixed, from the release live at the mark or one that hadn't
   * sent it on or before the day of the mark.
   */
  backAfterFix: boolean;
}

export interface ReadingGapsView {
  groups: ReadingGapGroup[];
  /** More ways of writing were seen than the list shows. */
  more: boolean;
}
