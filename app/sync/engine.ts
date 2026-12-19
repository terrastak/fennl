import { noteDepartures } from "../family/departures";
import type { DraftPutResponse, DraftsResponse } from "../../shared/drafts";
import type { DuplicateMatch, DuplicatePair, DuplicateQuery } from "../../shared/duplicates";
import { planKey as planFingerprint, type Entitlements } from "../../shared/entitlements";
import { addBlockedBy, type Usage } from "../../shared/limits";
import { RECIPE_SCHEMA_VERSION, type ImportSource } from "../../shared/recipe";
import {
  SYNC_RULES,
  checkChange,
  formatCursors,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  type SyncChange,
} from "../../shared/sync";
import type { CategoryData } from "../categories/tree";
import { photoAccount, photoCacheFor, type PhotoCache } from "../photos/cache";
import type { OverviewResponse } from "../../shared/recipeList";
import { compareTitles } from "../../shared/titleOrder";
import { LocalDb, LocalDbError } from "./dbClient";
import { noteDownloadedHere, takeEarlyOverview } from "./earlyOverview";
import type { SearchResults } from "./search";
import type {
  DraftItem,
  DraftToSend,
  ImportedRecipe,
  LocalDraft,
  LocalDraftWrite,
  OutboxEntry,
  PrintSet,
  RecipeDetail,
  RecipeSummary,
  TrashItem,
  Member,
} from "./dbProtocol";
import { batches, stampedAsSent } from "./records";
import { describe, reportProblem } from "../problems/report";
import type { SyncPhase, SyncStatus } from "./status";
import { canEdit, STARTING } from "./status";

// Keeping this browser's copy in step with the account (phase C4). Runs only in the tab that
// owns the local database (app/sync/tabs.ts); other tabs ask it.
//
// Every change is written here first and queued (the "outbox"), then sent. Free and Premium
// differ only by the plan's offline_enabled flag (CLAUDE.md: one client, one data layer):
// - Without it, a change is sent straight away, and editing pauses while that can't happen.
// - With it, changes wait while offline and are sent when the connection is back, retrying
//   with growing pauses.

/** How often to fetch while the app is open and visible, besides on opening and on focus. */
const FETCH_EVERY_MS = 60_000;
/** A short pause after a change, so a burst of changes goes in one push. */
const SEND_AFTER_MS = 300;
/** While an import runs (U30), how often lists read the local copy again. */
const QUIET_REFRESH_MS = 2000;
/** Pauses between retries after a failure: 2 s, doubling, at most a minute. */
const RETRY_MS = { first: 2_000, max: 60_000 };
/** A keepalive request (sent while the page closes) can carry at most 64 KB. */
const KEEPALIVE_BYTES = 60 * 1024;

/** Saves turned away this long are reported to Fennl (H4, Records › Problems). */
const STUCK_AFTER_MS = 10 * 60 * 1000;

/** A problem talking to the server. */
class SyncProblem extends Error {
  constructor(readonly phase: SyncPhase) {
    super(phase);
  }
}

async function request(path: string, init?: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new SyncProblem("offline");
  }
  if (res.ok) return res.json();
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  if (res.status === 401) throw new SyncProblem("signed_out");
  if (body?.error === "device_revoked" || body?.error === "device_not_registered") {
    throw new SyncProblem("signed_out");
  }
  if (body?.error === "upgrade_required") throw new SyncProblem("upgrade");
  throw new SyncProblem("waiting");
}

/** A draft request's answer (U27 part 3): the body, or the refusal's status and error. */
type DraftAnswer =
  { ok: true; body: unknown } | { ok: false; status: number; error: string | undefined };

async function draftRequest(path: string, init?: RequestInit): Promise<DraftAnswer> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new SyncProblem("offline");
  }
  if (res.status === 401) throw new SyncProblem("signed_out");
  if (res.ok) return { ok: true, body: await res.json() };
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  return { ok: false, status: res.status, error: body?.error };
}

/** A draft's removal, only up to the version this device has (DELETE /api/drafts/:id). */
function removalQuery(draft: DraftToSend): string {
  if ("editedAt" in draft.upTo) return `?editedAt=${draft.upTo.editedAt}`;
  return `?deviceEditedAt=${draft.upTo.deviceEditedAt}&sentAt=${Date.now()}`;
}

/** Refusals that sending the same draft again won't change: it's kept here, not sent again. */
const DRAFT_KEPT_HERE = new Set([
  "invalid_request",
  "invalid_draft",
  "too_large",
  "too_many",
  "limit",
]);

/**
 * Whether the plan allows offline editing, as last heard from the server, so an app opened with
 * no connection (phase C4b) behaves as the plan does. The server still decides every push.
 */
const planKey = (userId: string) => `fennl:offline-editing:${userId}`;

function rememberedPlan(userId: string): boolean {
  try {
    return localStorage.getItem(planKey(userId)) === "true";
  } catch {
    return false;
  }
}

function rememberPlan(userId: string, offlineEnabled: boolean) {
  try {
    localStorage.setItem(planKey(userId), String(offlineEnabled));
  } catch {
    // Not kept: an offline start then waits for the connection to allow editing.
  }
}

/** The recipe a change is about, if any. */
function recipeOf(change: SyncChange): string | null {
  if (change.kind === "recipe") return change.id;
  if (change.kind === "category") return null;
  return change.recipeId;
}

/** A fetched page with nothing in it, to put records fetched out of order in the copy. */
const EMPTY_PAGE: Omit<PullResponse, "usage"> = {
  members: [],
  recipes: [],
  opinions: [],
  made: [],
  notes: [],
  categories: [],
  recipeCategories: [],
  photos: [],
  cursors: {},
  more: false,
};

/** Times held changes are sent again in one go, at most (they converge well before). */
const RELEASES_PER_SYNC = 3;

/** The household's usage as last heard (phase C11), so a reload knows it before the first sync. */
const usageKey = (userId: string) => `fennl:usage:${userId}`;

function rememberedUsage(userId: string): Usage | null {
  try {
    const text = localStorage.getItem(usageKey(userId));
    return text ? (JSON.parse(text) as Usage) : null;
  } catch {
    return null;
  }
}

function rememberUsage(userId: string, usage: Usage) {
  try {
    localStorage.setItem(usageKey(userId), JSON.stringify(usage));
  } catch {
    // Not kept: known again at the next sync.
  }
}

/**
 * Whether this browser has downloaded the person's recipes once (2026-12-14): when it hasn't,
 * the quick list of every recipe is asked for at once, before the local copy has even opened.
 */
const downloadedKey = (userId: string) => `fennl:downloaded:${userId}`;

function downloadedBefore(userId: string): boolean {
  try {
    return localStorage.getItem(downloadedKey(userId)) === "1";
  } catch {
    return false;
  }
}

function rememberDownloaded(userId: string) {
  noteDownloadedHere();
  try {
    localStorage.setItem(downloadedKey(userId), "1");
  } catch {
    // Not kept: the quick list is asked for again at the next start, and not needed.
  }
}

export interface EngineEvents {
  status(status: SyncStatus): void;
  /** The local copy changed: lists should read it again. */
  changed(): void;
}

export class SyncEngine {
  private db = new LocalDb();
  private status: SyncStatus = STARTING;
  /** When saves started being turned away (H4); infinity once reported, until one goes through. */
  private waitingSince: number | null = null;
  private outbox: OutboxEntry[] = [];
  private running = false;
  /** The sync under way, for callers that want it finished (see sync). */
  private current: Promise<void> | null = null;
  private again = false;
  /** The fingerprint of the plan last fetched (U32); a sync answer with another fetches it again. */
  private planKey: string | null = null;
  private planChanged = false;
  private stopped = false;
  private retryMs = RETRY_MS.first;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  /** When the last change was made here (see save). */
  private lastChangedAt = 0;
  /**
   * New recipes the server turned away for a plan limit (phase C11), and every change for them.
   * They exist only here, so they're kept (not dropped like other refusals) and sent again once
   * the household has room. Forgotten on reload, when they're simply tried again.
   */
  private heldRecipes = new Set<string>();
  private releases = 0;
  private cleanup: (() => void)[] = [];
  private photoCache: PhotoCache;
  /** Where fetching the person's drafts got to (GET /api/drafts?since=); 0 fetches them all. */
  private draftsCursor = 0;

  // A first download (a new device, or one the browser cleared; owner's request 2026-12-14: the
  // recipe box must appear at once, never empty): the server's quick list of every recipe is
  // shown until every recipe is here, and a recipe opened before it arrives is fetched on its own.
  private firstDownload = false;
  /** The quick list, asked for (null when it couldn't be had). */
  private overview: Promise<OverviewResponse | null> | null = null;
  /** The quick list put in the copy's list, once the copy is open. */
  private previewReady: Promise<void> | null = null;
  /** The recipes the quick list holds, while it lasts. */
  private previewIds: Set<string> | null = null;
  private fetchingOne = new Map<string, Promise<void>>();
  private isOpen = false;
  private markOpen: () => void = () => undefined;
  /** The copy is open and it's known whether this is a first download (or opening failed). */
  private opened = new Promise<void>((resolve) => (this.markOpen = resolve));

  /**
   * acting: an admin is acting as this person (phase C12). Their copy is kept apart from the
   * person's own and starts empty, changes are never queued (saves go straight to the server),
   * and nothing about the account is remembered in this browser.
   */
  constructor(
    private readonly userId: string,
    private readonly deviceId: string,
    private readonly events: EngineEvents,
    private readonly acting = false,
  ) {
    this.photoCache = photoCacheFor(photoAccount(userId, acting));
    this.status = acting
      ? STARTING
      : { ...STARTING, offlineEnabled: rememberedPlan(userId), usage: rememberedUsage(userId) };
  }

  /** Held refreshes (U30): while an import runs, lists read the copy again at most this often. */
  private quiet = 0;
  private quietTimer: ReturnType<typeof setTimeout> | null = null;
  private quietWaiting = false;

  /** The local copy changed: lists read it again, at once, or every couple of seconds while held. */
  private changed() {
    if (this.quiet === 0) {
      this.events.changed();
      return;
    }
    this.quietWaiting = true;
    this.quietTimer ??= setTimeout(() => {
      this.quietTimer = null;
      if (!this.quietWaiting) return;
      this.quietWaiting = false;
      this.events.changed();
    }, QUIET_REFRESH_MS);
  }

  /**
   * While an import saves many changes (U30), lists refresh every couple of seconds rather than
   * after every save, which would read the whole library each time. Released, they refresh once.
   */
  holdRefresh(on: boolean) {
    this.quiet = Math.max(0, this.quiet + (on ? 1 : -1));
    if (this.quiet > 0) return;
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.quietTimer = null;
    this.quietWaiting = false;
    this.events.changed();
    this.keepThumbs();
    // What the import held back from fetching (see cycle) comes now.
    void this.sync();
  }

  private keepThumbs() {
    void this.db
      .call({ op: "photoHashes" })
      .then((hashes) => this.photoCache.keepThumbs(hashes))
      .catch(() => undefined);
  }

  private setStatus(next: Partial<SyncStatus>) {
    const held = this.outbox.filter((e) => this.isHeld(e)).length;
    this.status = { ...this.status, ...next, pending: this.outbox.length - held, held };
    this.events.status(this.status);
  }

  private isHeld(entry: OutboxEntry): boolean {
    const recipe = recipeOf(entry.change);
    return recipe !== null && this.heldRecipes.has(recipe);
  }

  /** Changes to send now: everything waiting but what's held for a plan limit. */
  private sendable(): OutboxEntry[] {
    return this.outbox.filter((e) => !this.isHeld(e));
  }

  /** The household's usage, from the server's latest answer (phase C11). */
  private heard(usage: Usage | undefined) {
    if (!usage) return;
    // The plan changed on the server (Premium given or ended): fetched again before this sync
    // ends, so it shows within seconds, not at the next start (U32).
    if (usage.plan && usage.plan !== this.planKey) this.planChanged = true;
    if (!this.acting) rememberUsage(this.userId, usage);
    this.setStatus({ usage });
    // Room again: what was held goes with the next send.
    if (this.heldRecipes.size > 0 && !addBlockedBy(usage) && this.releases < RELEASES_PER_SYNC) {
      this.releases += 1;
      this.heldRecipes.clear();
      this.setStatus({});
      this.again = true;
    }
  }

  /** Opens the local copy (waiting for a tab that just closed to let go of it), then syncs. */
  async start(): Promise<void> {
    // Asked for as the app started, when this browser had nothing (earlyOverview.ts); else now.
    const early = takeEarlyOverview(this.userId);
    if (early) this.overview = early.then((found) => found ?? this.fetchOverview());
    else if (this.acting || !downloadedBefore(this.userId)) this.overview = this.fetchOverview();
    try {
      await this.openCopy();
    } finally {
      // Opening failed: lists ask the copy, and hear why.
      this.isOpen = true;
      this.markOpen();
    }
  }

  /** Once the copy is open (or couldn't be): what the tab's requests wait for. */
  whenOpen(): Promise<void> {
    return this.opened;
  }

  private async openCopy(): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        await this.db.call({
          op: "open",
          userId: this.userId,
          file: this.acting ? `acting-${this.userId}` : this.userId,
        });
        if (this.acting) await this.db.call({ op: "wipe" });
        break;
      } catch (error) {
        if (!(error instanceof LocalDbError) || !error.busy || attempt >= 30 || this.stopped) {
          console.error("Couldn't open the local copy", error);
          this.setStatus({ phase: "unavailable" });
          return;
        }
        // The tab that had it is closing; its worker lets go in a moment.
        this.db.close();
        this.db = new LocalDb();
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    const snapshot = await this.db.call({ op: "snapshot" });
    this.outbox = snapshot.outbox;
    this.firstDownload = Object.keys(snapshot.cursors).length === 0 || snapshot.downloading;
    if (this.firstDownload) {
      this.overview ??= this.fetchOverview();
      this.previewReady = this.showOverview(this.overview);
    } else {
      this.overview = null;
      if (!this.acting) rememberDownloaded(this.userId);
    }
    this.isOpen = true;
    this.markOpen();
    this.setStatus({});
    this.changed();
    this.listen();
    // The plan and the first sync at once: the recipes needn't wait for the plan (2026-12-12).
    const plan = this.loadPlan();
    void this.sync();
    await plan;
  }

  stop() {
    this.stopped = true;
    for (const timer of this.timers) clearTimeout(timer);
    if (this.sendTimer) clearTimeout(this.sendTimer);
    for (const undo of this.cleanup) undo();
    this.db.close();
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  private listen() {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void this.loadPlan();
        void this.sync();
      }
    };
    const onOnline = () => void this.sync();
    // The browser knows the connection dropped: say so now, not at the next failed save.
    const onOffline = () => {
      if (this.status.phase !== "signed_out" && this.status.phase !== "upgrade") {
        this.setStatus({ phase: "offline" });
      }
    };
    // Changes not sent yet go out as the page closes; the server ignores repeats, so they're
    // simply sent again (and confirmed) next time.
    const onHide = () => this.flushOnClose();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("pagehide", onHide);
    const every = setInterval(() => {
      if (document.visibilityState === "visible") void this.sync();
    }, FETCH_EVERY_MS);
    this.cleanup.push(
      () => document.removeEventListener("visibilitychange", onVisible),
      () => window.removeEventListener("online", onOnline),
      () => window.removeEventListener("offline", onOffline),
      () => window.removeEventListener("pagehide", onHide),
      () => clearInterval(every),
    );
  }

  /** The plan decides whether changes may wait (offline_enabled). Never trusted by the server. */
  private async loadPlan() {
    try {
      const plan = (await request("/api/entitlements")) as Entitlements;
      this.planKey = planFingerprint(plan);
      this.setStatus({
        photos: {
          enabled: plan.images_enabled,
          maxPerRecipe: plan.max_photos_per_recipe,
          maxFileBytes: plan.image_max_file_bytes,
        },
      });
      if (this.acting) return;
      rememberPlan(this.userId, plan.offline_enabled);
      if (plan.offline_enabled !== this.status.offlineEnabled) {
        this.setStatus({ offlineEnabled: plan.offline_enabled });
      }
      // Ask the browser to keep the copy when changes may wait in it (C2: not every browser
      // agrees; home-screen apps usually do).
      if (plan.offline_enabled) void navigator.storage?.persist?.().catch(() => false);
    } catch {
      // Offline: keep what we knew.
    }
  }

  /** Saves a change here and queues it to be sent. */
  save(change: SyncChange): Promise<void> {
    return this.saveMany([change]);
  }

  /** Saves several changes at once (filing many recipes): all of them, or none. */
  async saveMany(changes: SyncChange[]): Promise<void> {
    if (changes.length === 0) return;
    const checkedChanges = this.checked(changes);
    const { seqs } = await this.db.call({
      op: "enqueue",
      changes: checkedChanges,
      now: new Date().toISOString(),
    });
    this.queued(checkedChanges, seqs);
  }

  /**
   * Changes checked and stamped: each later than the one before, even within a millisecond, so
   * the server keeps the last of two quick changes to the same field. Throws when editing is
   * paused.
   */
  private checked(changes: SyncChange[]): SyncChange[] {
    const checkedChanges = changes.map((change) => {
      const changedAt = Math.max(change.changedAt, this.lastChangedAt + 1);
      this.lastChangedAt = changedAt;
      const checked = checkChange({ ...change, changedAt });
      if (!checked.ok) throw new Error(`Invalid change: ${JSON.stringify(checked.issues)}`);
      return checked.value;
    });
    if (!canEdit(this.status)) throw new Error("Editing is paused.");
    return checkedChanges;
  }

  private queued(changes: SyncChange[], seqs: number[]) {
    changes.forEach((change, i) => this.outbox.push({ seq: seqs[i] ?? 0, change }));
    this.setStatus({});
    this.sendSoon();
  }

  /** The local copy changed: lists read it again, and it's sent in a moment. */
  private sendSoon() {
    this.changed();
    if (this.sendTimer) clearTimeout(this.sendTimer);
    this.sendTimer = setTimeout(() => void this.sync(), SEND_AFTER_MS);
  }

  // --- Drafts (U27 part 3) -------------------------------------------------------------------
  // The editor keeps what's typed as a draft: written here, then sent whole to the account. On
  // Premium a draft waits here while there's no connection; on Free editing pauses, as for any
  // change (canEdit). Done turns the draft into ordinary changes (finishDraft).

  /** Keeps a draft here and sends it in a moment; answers the version written. Throws when editing is paused. */
  async saveDraft(draft: LocalDraftWrite): Promise<number> {
    if (!canEdit(this.status)) throw new Error("Editing is paused.");
    const { version } = await this.db.call({ op: "putDraft", draft });
    this.sendSoon();
    return version;
  }

  /**
   * Throws a draft away (Discard): here at once, from the account when it can be. Only the
   * version the editor shows (null: whatever is here); false when a newer one is here.
   */
  async discardDraft(recipeId: string, version: number | null = null): Promise<boolean> {
    const { stale } = await this.db.call({ op: "dropDraft", recipeId, version });
    this.sendSoon();
    return !stale;
  }

  /**
   * Done: the draft's changes queued and the draft removed, in one go, for the version the
   * editor shows; false (nothing queued) when a newer one is here. The removal reaches the
   * account only once every one of these changes has been taken (pushDrafts).
   */
  async finishDraft(
    recipeId: string,
    changes: SyncChange[],
    version: number | null = null,
  ): Promise<boolean> {
    const checkedChanges = this.checked(changes);
    const { seqs, stale } = await this.db.call({
      op: "finishDraft",
      recipeId,
      changes: checkedChanges,
      now: new Date().toISOString(),
      version,
    });
    if (stale) return false;
    this.queued(checkedChanges, seqs);
    return true;
  }

  getDraft(recipeId: string): Promise<LocalDraft | null> {
    return this.db.call({ op: "getDraft", recipeId });
  }

  listDrafts(): Promise<DraftItem[]> {
    return this.db.call({ op: "listDrafts" });
  }

  /** Empties this browser's copy (an admin's, when they stop acting as someone). */
  async wipe(): Promise<void> {
    this.outbox = [];
    await this.db.call({ op: "wipe" });
    await this.photoCache.clear();
    this.stop();
  }

  async listRecipes(): Promise<RecipeSummary[]> {
    // The quick list came before the copy opened: shown straight away.
    if (!this.isOpen && this.overview) {
      const early = await Promise.race([this.overview, this.opened.then(() => null)]);
      // An empty box waits for the copy: its Add recipe works only once the copy is open.
      if (early && early.recipes.length > 0 && !this.isOpen) {
        return [...early.recipes].sort((a, b) => compareTitles(a.title, b.title));
      }
    }
    await this.opened;
    // A first download: never an empty list before the quick list is in.
    if (this.previewReady) await this.previewReady;
    return this.db.call({ op: "listRecipes" });
  }

  async getRecipe(id: string): Promise<RecipeDetail | null> {
    const found = await this.db.call({ op: "getRecipe", recipeId: id });
    if (found || !this.previewIds?.has(id)) return found;
    // In the quick list but not downloaded yet: fetched on its own.
    await this.fetchOne(id);
    return this.db.call({ op: "getRecipe", recipeId: id });
  }

  private fetchQuery(): string {
    return new URLSearchParams({
      deviceId: this.deviceId,
      schemaVersion: String(RECIPE_SCHEMA_VERSION),
    }).toString();
  }

  private async fetchOverview(): Promise<OverviewResponse | null> {
    try {
      return (await request(`/api/sync/overview?${this.fetchQuery()}`)) as OverviewResponse;
    } catch {
      return null;
    }
  }

  /** The quick list into the copy: its people and categories kept, its recipes shown. */
  private async showOverview(overview: Promise<OverviewResponse | null>): Promise<void> {
    try {
      const found = await overview;
      if (!found || this.stopped || !this.firstDownload) return;
      await this.db.call({
        op: "applyPull",
        page: {
          ...EMPTY_PAGE,
          members: found.members,
          categories: found.categories,
        },
        now: new Date().toISOString(),
        bulk: true,
        ahead: true,
      });
      // Not between this check and the call (the download may have finished meanwhile).
      if (!this.firstDownload) return;
      this.previewIds = new Set(found.recipes.map((r) => r.id));
      await this.db.call({ op: "setPreview", recipes: found.recipes });
      this.changed();
    } catch {
      // The download brings everything anyway.
    }
  }

  private fetchOne(id: string): Promise<void> {
    let fetching = this.fetchingOne.get(id);
    if (!fetching) {
      fetching = (async () => {
        try {
          const page = (await request(
            `/api/sync/recipe/${encodeURIComponent(id)}?${this.fetchQuery()}`,
          )) as Omit<PullResponse, "usage">;
          await this.db.call({ op: "applyPull", page, now: new Date().toISOString(), ahead: true });
        } catch {
          // Shown once the download reaches it.
        } finally {
          this.fetchingOne.delete(id);
        }
      })();
      this.fetchingOne.set(id, fetching);
    }
    return fetching;
  }

  getCategories(): Promise<CategoryData> {
    return this.db.call({ op: "getCategories" });
  }

  search(query: string): Promise<SearchResults> {
    return this.db.call({ op: "search", query });
  }

  /** Which recipes have each word in their ingredients (phase C13a). */
  ingredientMatches(words: string[]): Promise<Record<string, string[]>> {
    return this.db.call({ op: "ingredientMatches", words });
  }

  /** Categories worth suggesting for a recipe (phase C13c). */
  suggestCategories(recipeId: string): Promise<string[]> {
    return this.db.call({ op: "suggestCategories", recipeId });
  }

  listTrash(): Promise<TrashItem[]> {
    return this.db.call({ op: "listTrash" });
  }

  /** How many recipes are in Trash (U21). */
  countTrash(): Promise<number> {
    return this.db.call({ op: "countTrash" });
  }

  /** The household, the signed-in person first (G1 part 2). */
  listMembers(): Promise<Member[]> {
    return this.db.call({ op: "listMembers" });
  }

  importedRecipes(source: ImportSource): Promise<ImportedRecipe[]> {
    return this.db.call({ op: "importedRecipes", source });
  }

  recipeLinks(): Promise<Record<string, string[]>> {
    return this.db.call({ op: "recipeLinks" });
  }

  printRecipes(ids: string[], withLinked: boolean, withNotes = true): Promise<PrintSet> {
    return this.db.call({ op: "printRecipes", recipeIds: ids, withLinked, withNotes });
  }

  findDuplicates(query: DuplicateQuery): Promise<DuplicateMatch[]> {
    return this.db.call({ op: "findDuplicates", query });
  }

  /** Pairs of recipes that may be the same recipe, looking through the whole library (C14). */
  findDuplicatePairs(): Promise<DuplicatePair[]> {
    return this.db.call({ op: "findDuplicatePairs" });
  }

  photoHashes(): Promise<string[]> {
    return this.db.call({ op: "photoHashes" });
  }

  /**
   * Deletes recipes in Trash for good (phase C9): all of them, or those named. Needs a
   * connection. What's waiting is sent first, so a recipe just put back isn't deleted after all.
   * Returns how many were deleted.
   */
  async emptyTrash(recipeIds?: string[]): Promise<number> {
    // A sync may already be running (then sync() only asks for another): wait for it, briefly.
    // Held new recipes (phase C11) aren't in Trash, so they needn't wait.
    for (let i = 0; i < 20 && (this.running || this.sendable().length > 0); i++) {
      await this.sync();
      if (this.running || this.sendable().length > 0) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      if (this.status.phase === "offline") break;
    }
    if (this.sendable().length > 0) throw new Error("Changes are still waiting to be sent.");
    const answer = (await request("/api/trash/empty", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(recipeIds ? { recipeIds } : {}),
    })) as { expunged: number };
    await this.sync();
    return answer.expunged;
  }

  /**
   * Sends what's waiting, then fetches what's new. One at a time; a request meanwhile runs after,
   * and resolves once everything is done, the run under way included (U32: answering at once
   * let a caller waiting for "all saved" ask again and again, so a slow connection never got
   * there). Never awaited from inside a sync.
   */
  async sync(): Promise<void> {
    if (this.stopped || this.status.phase === "unavailable") return;
    if (this.running) {
      this.again = true;
      return this.current ?? undefined;
    }
    this.running = true;
    this.releases = 0;
    this.current = (async () => {
      try {
        do {
          this.again = false;
          await this.cycle();
        } while (this.again && !this.stopped);
      } finally {
        this.running = false;
        this.current = null;
      }
    })();
    return this.current;
  }

  private async cycle() {
    if (this.status.phase === "signed_out" || this.status.phase === "upgrade") return;
    this.setStatus({ phase: "syncing" });
    try {
      // Done's changes go before its draft's removal, so the account never has neither.
      await this.push();
      await this.pushDrafts();
      // While an import is under way (U32) nothing is fetched: the server would only send back
      // what this device just sent, every recipe again after its photos, page after page between
      // saves. Fetched once it ends (holdRefresh).
      if (this.quiet === 0) await this.pull();
      if (this.planChanged) {
        this.planChanged = false;
        await this.loadPlan();
      }
      if (this.quiet === 0) await this.pullDrafts();
      // Records sent are worked out again from what the server sent back, so not before it's
      // fetched (U34: during an import, a recipe it had sent dropped out of the list until the
      // import ended and it came back).
      if (this.quiet === 0) await this.db.call({ op: "recheck", now: new Date().toISOString() });
      await this.db.call({ op: "tidyDrafts" });
      this.retryMs = RETRY_MS.first;
      this.waitingSince = null;
      this.setStatus({ phase: "saved", lastSyncedAt: new Date().toISOString() });
      // Every photo's small copy is kept here, so lists show them offline (phase D2). Not while an
      // import is under way (U30): it keeps the copies of the photos it sends, and looking up
      // every photo after each sync would slow it; done once it ends.
      if (this.quiet === 0) this.keepThumbs();
    } catch (error) {
      const phase = error instanceof SyncProblem ? error.phase : "waiting";
      if (!(error instanceof SyncProblem)) {
        console.error("Sync failed", error);
        reportProblem({ kind: "error", ...describe(error) });
      }
      // Problems (H4): changes the server keeps turning away for 10 minutes are reported, once
      // for each time it happens (offline doesn't count: that's the connection, not Fennl).
      if (phase === "waiting") {
        const now = Date.now();
        this.waitingSince ??= now;
        if (now - this.waitingSince >= STUCK_AFTER_MS && this.outbox.length > 0) {
          reportProblem({
            kind: "stuck",
            message: "Changes waiting on this device for 10 minutes",
          });
          this.waitingSince = Number.POSITIVE_INFINITY;
        }
      } else if (phase !== "offline") {
        this.waitingSince = null;
      }
      this.setStatus({ phase });
      if (phase === "offline" || phase === "waiting") {
        this.timers.push(setTimeout(() => void this.sync(), this.retryMs));
        this.retryMs = Math.min(this.retryMs * 2, RETRY_MS.max);
      }
    }
    this.changed();
  }

  /** The waiting changes as a push. Without offline editing they're always fresh (see below). */
  private pushBody(entries: OutboxEntry[]): PushRequest {
    const sentAt = Date.now();
    return {
      deviceId: this.deviceId,
      schemaVersion: RECIPE_SCHEMA_VERSION,
      sentAt,
      // Without offline editing a change waits only while a save is being retried (editing is
      // paused meanwhile, and there's one device), so it's sent as made now; the server would
      // otherwise take a delayed save for an offline queue.
      changes: this.status.offlineEnabled
        ? entries.map((e) => e.change)
        : stampedAsSent(
            entries.map((e) => e.change),
            sentAt,
          ),
    };
  }

  /** Sends what's waiting, and what was saved meanwhile (U32: before anything is fetched). */
  private async push() {
    for (let round = 0; round < 1000 && this.sendable().length > 0; round++) {
      await this.pushWaiting();
    }
  }

  private async pushWaiting() {
    const waiting = this.sendable();
    if (waiting.length === 0) return;
    const margin = 64 * 1024;
    for (const batch of batches(
      waiting,
      SYNC_RULES.changesPerPush,
      SYNC_RULES.pushBytes - margin,
    )) {
      const { results, usage, historyFull } = (await request("/api/sync/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(this.pushBody(batch)),
      })) as PushResponse;
      // Kept, already there, or refused for good: no longer waiting. A failed save stays, and so
      // does a new recipe turned away for a plan limit (with everything for it).
      let failed = false;
      const refused: number[] = [];
      const done = batch.filter((entry, i) => {
        const result = results[i];
        if (result?.status !== "rejected") return true;
        if (result.reason === "failed") {
          failed = true;
          return false;
        }
        const recipe = recipeOf(entry.change);
        const isNew = entry.change.kind === "recipe" && entry.change.create !== undefined;
        if (result.reason === "limit" && recipe && (isNew || this.heldRecipes.has(recipe))) {
          this.heldRecipes.add(recipe);
          return false;
        }
        console.warn("The server refused a change", result, entry.change);
        refused.push(entry.seq);
        return true;
      });
      const applied = batch.flatMap((entry, i) =>
        results[i]?.status === "applied" ? [entry.seq] : [],
      );
      await this.db.call({
        op: "ack",
        seqs: done.map((e) => e.seq),
        applied,
        now: new Date().toISOString(),
      });
      // Done's changes refused for good: the draft comes back, still in the account (U27 part 3).
      if (refused.length > 0) await this.db.call({ op: "finishRefused", seqs: refused });
      const sent = new Set(done.map((e) => e.seq));
      this.outbox = this.outbox.filter((e) => !sent.has(e.seq));
      this.setStatus(
        historyFull?.length
          ? { historyFull: [...new Set([...this.status.historyFull, ...historyFull])] }
          : {},
      );
      this.heard(usage);
      if (failed) throw new SyncProblem("waiting");
    }
  }

  private async pull() {
    let { cursors } = await this.db.call({ op: "snapshot" });
    // Nothing kept here yet (a first start, or the browser cleared it): the first page comes in
    // the usual size, so the first recipes show quickly, then large pages; each page is fetched
    // while the one before is being stored; and recipes are indexed for search once at the end
    // (owner's request 2026-12-12: a first start took 10 seconds or more).
    const bulk = Object.keys(cursors).length === 0 || this.firstDownload;
    // The quick list goes first: the page draws it before the first page of recipes, which
    // would otherwise keep the phone busy just then.
    if (bulk && this.previewReady) await this.previewReady;
    // Kept, so a reload before the end carries on as a first download (the quick list again).
    if (bulk) await this.db.call({ op: "setDownloading", on: true });
    let done = false;
    const fetchPage = (since: typeof cursors, large: boolean) => {
      const query = new URLSearchParams({
        deviceId: this.deviceId,
        schemaVersion: String(RECIPE_SCHEMA_VERSION),
        since: formatCursors(since),
        ...(large ? { size: "large" } : {}),
      });
      const page = request(`/api/sync/pull?${query.toString()}`) as Promise<PullResponse>;
      // Fetched ahead: a failure is seen when it's awaited, never as an unhandled rejection.
      page.catch(() => undefined);
      return page;
    };
    let next = fetchPage(cursors, false);
    try {
      for (let page = 0; page < 1000; page++) {
        const pulled = await next;
        if (pulled.more) next = fetchPage(pulled.cursors, bulk);
        const departed = await this.db.call({
          op: "applyPull",
          page: pulled,
          now: new Date().toISOString(),
          bulk,
        });
        if (!this.acting) noteDepartures(this.userId, departed);
        cursors = pulled.cursors;
        this.heard(pulled.usage);
        if (!pulled.more) {
          done = true;
          return;
        }
        this.changed();
      }
    } finally {
      if (bulk) {
        // Whatever came in is searchable, even when the download stopped part way.
        const indexed = this.db.call({ op: "indexAll" }).catch(() => undefined);
        if (done) this.finishDownload();
        await indexed;
      }
    }
  }

  /** Every recipe is here: the quick list is no longer needed. */
  private finishDownload() {
    this.firstDownload = false;
    this.previewIds = null;
    this.overview = null;
    void this.db.call({ op: "setPreview", recipes: null }).catch(() => undefined);
    void this.db.call({ op: "setDownloading", on: false }).catch(() => undefined);
    if (!this.acting) rememberDownloaded(this.userId);
  }

  /** Drafts written or removed here, to the account. */
  private async pushDrafts() {
    const waiting = await this.db.call({ op: "draftsToSend" });
    for (const draft of waiting) await this.sendDraft(draft);
  }

  private async sendDraft(draft: DraftToSend) {
    const path = `/api/drafts/${encodeURIComponent(draft.recipeId)}`;
    if (draft.deleting) {
      // Only the version this device knew: a newer one written on another device stays.
      const answer = await draftRequest(`${path}${removalQuery(draft)}`, { method: "DELETE" });
      if (!answer.ok && answer.status !== 404) throw new SyncProblem("waiting");
      // A newer one stayed: fetch every draft again, so this device has it.
      if (answer.ok && !(answer.body as { removed?: boolean }).removed) this.draftsCursor = 0;
      await this.db.call({ op: "draftGone", recipeId: draft.recipeId });
      return;
    }
    const answer = await draftRequest(path, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        draft: draft.data,
        startedAt: draft.startedAt,
        editedAt: draft.editedAt,
        sentAt: Date.now(),
      }),
    });
    if (answer.ok) {
      const { draft: server, kept } = answer.body as DraftPutResponse;
      await this.db.call({
        op: "draftSent",
        recipeId: draft.recipeId,
        editedAt: draft.editedAt,
        server,
        kept,
      });
      return;
    }
    // Its recipe went to Trash, or out of sight: the draft goes too.
    if (answer.error === "in_trash" || answer.error === "not_found") {
      await this.db.call({ op: "draftGone", recipeId: draft.recipeId });
      return;
    }
    if (answer.error && DRAFT_KEPT_HERE.has(answer.error)) {
      console.warn("The server refused a draft", answer.error, draft.recipeId);
      await this.db.call({
        op: "draftRefused",
        recipeId: draft.recipeId,
        editedAt: draft.editedAt,
        problem: answer.error,
      });
      return;
    }
    throw new SyncProblem("waiting");
  }

  /** The person's drafts from the account: another device's, or this one's after a reload. */
  private async pullDrafts() {
    for (let page = 0; page < 100; page++) {
      const answer = (await request(`/api/drafts?since=${this.draftsCursor}`)) as DraftsResponse;
      await this.db.call({
        op: "applyDrafts",
        drafts: answer.drafts,
        ids: answer.more ? null : answer.ids,
      });
      this.draftsCursor = answer.cursor;
      if (!answer.more) return;
    }
  }

  /** Drafts not in the account yet go as the page closes too, those small enough (best effort). */
  private flushDraftsOnClose() {
    void this.db
      .call({ op: "draftsToSend" })
      .then((waiting) => {
        for (const draft of waiting) {
          const path = `/api/drafts/${encodeURIComponent(draft.recipeId)}`;
          if (draft.deleting) {
            void fetch(`${path}${removalQuery(draft)}`, {
              method: "DELETE",
              keepalive: true,
            }).catch(() => undefined);
            continue;
          }
          const body = JSON.stringify({
            draft: draft.data,
            startedAt: draft.startedAt,
            editedAt: draft.editedAt,
            sentAt: Date.now(),
          });
          if (body.length > KEEPALIVE_BYTES) continue;
          void fetch(path, {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body,
            keepalive: true,
          }).catch(() => undefined);
        }
      })
      .catch(() => undefined);
  }

  private flushOnClose() {
    this.flushDraftsOnClose();
    const waiting = this.sendable();
    if (waiting.length === 0) return;
    const fits: OutboxEntry[] = [];
    let bytes = 512;
    for (const entry of waiting) {
      const size = JSON.stringify(entry.change).length + 1;
      if (bytes + size > KEEPALIVE_BYTES) break;
      fits.push(entry);
      bytes += size;
    }
    if (fits.length === 0) return;
    void fetch("/api/sync/push", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(this.pushBody(fits)),
      keepalive: true,
    }).catch(() => undefined);
  }
}
