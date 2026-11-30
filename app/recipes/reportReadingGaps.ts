import {
  gapDay,
  gapKey,
  gapRecords,
  REPORT_MAX,
  type GapList,
  type GapRecord,
} from "../../shared/readingRecord";
import { activeSyncClient } from "../sync/useSync";
import { untoldToday, type RecipeLists, type Told } from "./readingGapsTold";

// The record of what Fennl can't read (U28, owner's choice 7 of part 2): after Done in the recipe
// editor or an import is saved, the wordings Fennl couldn't read in its Ingredients and
// Directions go to the server (POST /api/reading-gaps), each at most once a day from this device.
// Never while typing, never while an admin acts as someone, never offline, and never in the way:
// the reading is done in small slices after the save, nothing waits for it and a failure is
// ignored. Saves close together (an import's batches) are gathered and sent after a quiet
// moment, paced under the server's limit, and a wording counts as told only once the server has
// taken it.

export { listsOf } from "./readingGapsTold";

const TOLD_KEY = "fennl:reading-gaps-told";
/** At most this many lines are read from one save (a sanity cap). */
const LINES_MAX = 50_000;
/** Wordings gathered before they are sent without waiting for a quiet moment. */
const PENDING_MAX = 1_000;
/** Lines read before giving the page a moment. */
const SLICE = 200;
/** How long after the last save the gathered wordings are sent. */
const QUIET_MS = 2_000;
/** Reports sent a minute at most (the server takes 30). */
const PER_MINUTE = 20;
const MINUTE_MS = 60_000;

// Kept in memory too, so the rule holds on this page when the device's storage can't be used.
let remembered: Told | null = null;
const pending = new Map<string, GapRecord>();
let timer: ReturnType<typeof setTimeout> | null = null;
let queue: Promise<void> = Promise.resolve();
/** When the reports of the last minute went. */
const sentAt: number[] = [];
let listening = false;

function readTold(): Told | null {
  try {
    const value = JSON.parse(localStorage.getItem(TOLD_KEY) ?? "null") as Told | null;
    if (value && typeof value.day === "string" && Array.isArray(value.told)) {
      // Merged with this page's, in case the storage was refused earlier today.
      if (remembered?.day === value.day) {
        return { day: value.day, told: [...new Set([...value.told, ...remembered.told])] };
      }
      return value;
    }
  } catch {
    // Not kept on this device: this page's memory serves.
  }
  return remembered;
}

function keepTold(told: Told) {
  remembered = told;
  try {
    localStorage.setItem(TOLD_KEY, JSON.stringify(told));
  } catch {
    // Not kept on this device.
  }
}

const release = () => (typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev");
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const canSend = () => {
  const client = activeSyncClient();
  if (!client || client.acting) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  return client.getStatus().phase !== "offline";
};

/** The wordings Fennl couldn't read in these lists, read a slice at a time. */
async function recordsIn(all: readonly RecipeLists[]): Promise<GapRecord[]> {
  const out: GapRecord[] = [];
  let read = 0;
  let sinceBreak = 0;
  for (const lists of all) {
    for (const list of ["ingredients", "directions"] as GapList[]) {
      const lines = (lists[list] ?? []).slice(0, Math.max(0, LINES_MAX - read));
      read += lines.length;
      out.push(...gapRecords(lines, list));
      sinceBreak += lines.length;
      if (sinceBreak >= SLICE) {
        sinceBreak = 0;
        await wait(0);
      }
    }
  }
  return out;
}

/** Waits until one more report fits in the minute. */
async function paced() {
  for (;;) {
    const now = Date.now();
    while (now - (sentAt[0] ?? now) >= MINUTE_MS) sentAt.shift();
    if (sentAt.length < PER_MINUTE) {
      sentAt.push(now);
      return;
    }
    await wait((sentAt[0] ?? now) + MINUTE_MS - now);
  }
}

/** Sends what was gathered; what the server didn't take is tried again with a later save. */
async function flush() {
  if (pending.size === 0) return;
  const gathered = [...pending.values()];
  pending.clear();
  if (!canSend()) return;
  const { send } = untoldToday(gathered, readTold(), gapDay(Date.now()));
  for (let i = 0; i < send.length; i += REPORT_MAX) {
    const slice = send.slice(i, i + REPORT_MAX);
    await paced();
    const ok = await fetch("/api/reading-gaps", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ release: release(), gaps: slice }),
      keepalive: true,
    })
      .then((res) => res.ok)
      .catch(() => false);
    if (!ok) return;
    keepTold(untoldToday(slice, readTold(), gapDay(Date.now())).next);
  }
}

function sendSoon() {
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    queue = queue.then(flush).catch(() => undefined);
  }, QUIET_MS);
}

function sendNow() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  queue = queue.then(flush).catch(() => undefined);
}

async function gather(all: readonly RecipeLists[]) {
  await wait(0);
  const records = await recordsIn(all);
  const told = readTold();
  const today = gapDay(Date.now());
  const toldToday = new Set(told?.day === today ? told.told : []);
  for (const r of records) {
    const key = gapKey(r);
    if (toldToday.has(key) || pending.has(key)) continue;
    pending.set(key, r);
    if (pending.size >= PENDING_MAX) {
      // A big import: send what's gathered (paced) and carry on gathering behind it.
      await flush();
    }
  }
  if (pending.size > 0) sendSoon();
}

/** Sends what Fennl couldn't read in recipes just saved. Returns at once. */
export function reportReadingGaps(all: readonly RecipeLists[]): void {
  if (all.length === 0 || !canSend()) return;
  if (!listening && typeof window !== "undefined") {
    listening = true;
    // Leaving the page: what's gathered goes now rather than after the quiet moment.
    window.addEventListener("pagehide", sendNow);
  }
  queue = queue.then(() => gather(all)).catch(() => undefined);
}
