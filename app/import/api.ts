import type {
  ReadAgainError,
  ImportJobDetail,
  ImportJobSummary,
  ImportPhotosError,
  ImportPhotosResponse,
  ImportTextError,
  ImportTextResponse,
  ImportWebError,
  ImportWebResponse,
} from "../../shared/importJobs";
import type {
  PdfFindError,
  PdfFindPage,
  PdfFindResponse,
  PdfReadRequest,
} from "../../shared/pdfImport";
import type {
  PhotoGroupError,
  PhotoGroupRequest,
  PhotoGroupResponse,
} from "../../shared/photoGroups";
import { SHARED_FILE_RULES, type SharedFileReason } from "../../shared/sharedFiles";
import { AI_PAUSED_TEXT } from "../limits/limitText";

// The import routes (worker/import/routes.ts), for the Import page and the review screen.

export type ImportProblem = ImportWebError | "offline" | "failed";

/** Sends a web page to be read into drafts. */
export async function importWebPage(
  html: string,
  url: string | null,
): Promise<{ jobs: ImportJobSummary[] } | { problem: ImportProblem }> {
  let res: Response;
  try {
    res = await fetch("/api/import/web", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ html, url }),
    });
  } catch {
    return { problem: "offline" };
  }
  if (res.ok) return (await res.json()) as ImportWebResponse;
  const error = ((await res.json().catch(() => ({}))) as { error?: ImportWebError }).error;
  return { problem: error ?? "failed" };
}

/** Photos of one recipe's pages, already uploaded, to be read into drafts (phase E9). */
export async function importPhotoPages(
  hashes: string[],
  /** Every page is a screenshot (phase E11). */
  screenshots = false,
): Promise<{ jobs: ImportJobSummary[] } | { problem: ImportPhotosError | "offline" | "failed" }> {
  let res: Response;
  try {
    res = await fetch("/api/import/photos", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pages: hashes, screenshots }),
    });
  } catch {
    return { problem: "offline" };
  }
  if (res.ok) return (await res.json()) as ImportPhotosResponse;
  const error = ((await res.json().catch(() => ({}))) as { error?: ImportPhotosError }).error;
  return { problem: error ?? "failed" };
}

/** What to tell people when reading photos didn't work. */
export function photoProblemText(problem: ImportPhotosError | "offline" | "failed"): string {
  switch (problem) {
    case "no_recipe":
      return "Fennl couldn't find a recipe in those photos. If they're blurry or dark, clearer ones may help.";
    case "ai_import_not_included":
      return "Reading recipes from photos is part of Premium.";
    case "monthly_limit":
      return "This month's AI imports are used up. They start again on the 1st.";
    case "paused":
      return "Reading with AI is paused for now. Please try again later.";
    case "ai_unavailable":
      return "Fennl couldn't read the photos just now. Please try again in a few minutes.";
    case "too_many_pages":
      return "That's more photos than one recipe takes. Remove a few and try again.";
    case "pages_too_large":
      return "Those photos are too large to read together. Remove a page or two and try again.";
    case "page_missing":
      return "One of the photos couldn't be found. Please try again.";
    case "rate_limited":
      return "That's a lot of recipes at once. Wait a minute, then try again.";
    case "offline":
      return "Importing needs a connection. Try again when you're back online.";
    case "invalid_request":
    case "failed":
      return "The photos couldn't be read. Please try again.";
  }
}

/** Recipe text pasted into the Import page, to be read into drafts (phase E15). */
/** Finds the recipes in a PDF's pages (phase E12): free, not an import. */
export async function findPdfRecipes(
  pageCount: number,
  pages: PdfFindPage[],
): Promise<PdfFindResponse | { problem: PdfFindError | "offline" | "failed" }> {
  let res: Response;
  try {
    res = await fetch("/api/import/pdf/find", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pageCount, pages }),
    });
  } catch {
    return { problem: "offline" };
  }
  if (res.ok) return (await res.json()) as PdfFindResponse;
  const error = ((await res.json().catch(() => ({}))) as { error?: PdfFindError }).error;
  return { problem: error ?? "failed" };
}

/** Reads one recipe of a PDF from its pages, already uploaded (phase E12): one AI import. */
export async function importPdfRecipe(
  request: PdfReadRequest,
): Promise<{ jobs: ImportJobSummary[] } | { problem: ImportPhotosError | "offline" | "failed" }> {
  let res: Response;
  try {
    res = await fetch("/api/import/pdf", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
    });
  } catch {
    return { problem: "offline" };
  }
  if (res.ok) return (await res.json()) as ImportPhotosResponse;
  const error = ((await res.json().catch(() => ({}))) as { error?: ImportPhotosError }).error;
  return { problem: error ?? "failed" };
}

/** What to tell people when finding a PDF's recipes didn't work. */
export function pdfFindProblemText(problem: PdfFindError | "offline" | "failed"): string {
  switch (problem) {
    case "ai_import_not_included":
      return "Reading recipes from PDFs is part of Premium.";
    case "too_many_pages":
      return "This PDF has more than 100 pages. Save the pages with the recipes you want as a smaller PDF and try that.";
    case "pages_too_large":
      return "This PDF's scanned pages are too large to send. Try a smaller PDF.";
    case "rate_limited":
      return "That's a lot of PDFs in a short time. Try again in a minute.";
    case "paused":
      return AI_PAUSED_TEXT;
    case "monthly_limit":
      return "You've used this month's AI imports. They start again next month.";
    case "offline":
      return "Finding the recipes needs a connection. Try again when you're back online.";
    default:
      return "Fennl couldn't look through this PDF just now. Please try again.";
  }
}

export async function importPastedText(
  text: string,
  /** A document's text (phase E18): its file name, and how many pictures it offers. */
  document?: { fileName: string; pictures: number },
): Promise<ImportTextResponse | { problem: ImportTextError | "offline" | "failed" }> {
  let res: Response;
  try {
    res = await fetch("/api/import/text", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(document ? { text, ...document } : { text }),
    });
  } catch {
    return { problem: "offline" };
  }
  if (res.ok) return (await res.json()) as ImportTextResponse;
  const error = ((await res.json().catch(() => ({}))) as { error?: ImportTextError }).error;
  return { problem: error ?? "failed" };
}

/** Hands a document's picture to its draft (phase E18), for the review screen to offer. */
export async function giveDraftPicture(
  jobId: string,
  input: number,
  picture: Blob,
): Promise<boolean> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(jobId)}/inputs/${input}`, {
    method: "POST",
    body: picture,
  }).catch(() => null);
  return Boolean(res?.ok);
}

/** What to tell people when reading pasted text didn't work. */
export function pastedProblemText(problem: ImportTextError | "offline" | "failed"): string {
  switch (problem) {
    case "no_recipe":
      return "Fennl couldn't find a recipe in that text.";
    case "web_address":
      return "That's a web address. Fennl can't import from a link yet. Open the page and use the Fennl extension, or save the page and import the file.";
    case "text_too_large":
      return "That's too much text for one import. Paste just the recipe, or a few recipes at a time.";
    case "ai_import_not_included":
      return "Fennl can read recipes it can follow clearly: a title, then “Ingredients” and “Directions” headings. This text isn't laid out that way, so it would need reading with AI, which is part of Premium.";
    case "import_not_included":
      return "Importing isn't part of your plan.";
    case "daily_limit":
      return "That's as many imports as your plan allows today. Try again tomorrow.";
    case "monthly_limit":
      return "That text needs reading with AI, and this month's AI imports are used up. They start again on the 1st.";
    case "paused":
      return "That text needs reading with AI, which is paused for now. Please try again later.";
    case "ai_unavailable":
      return "Fennl couldn't read that text just now. Please try again in a few minutes.";
    case "rate_limited":
      return "That's a lot at once. Wait a minute, then try again.";
    case "offline":
      return "Importing needs a connection. Try again when you're back online.";
    case "invalid_request":
    case "failed":
      return "That text couldn't be imported. Please try again.";
  }
}

/** The drafts waiting for review. Null when they can't be fetched. */
export async function importJobs(): Promise<ImportJobSummary[] | null> {
  const res = await fetch("/api/import/jobs").catch(() => null);
  if (!res?.ok) return null;
  return ((await res.json()) as { jobs: ImportJobSummary[] }).jobs;
}

/** One draft. Null when it isn't there (saved elsewhere, discarded); undefined when offline. */
export async function importJob(id: string): Promise<ImportJobDetail | null | undefined> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(id)}`).catch(() => null);
  if (!res) return undefined;
  if (res.status === 404) return null;
  if (!res.ok) return undefined;
  return (await res.json()) as ImportJobDetail;
}

/** `keepalive`: still sent if the page is being left (an Undo whose time ran out, U19). */
export async function discardImportJob(id: string, keepalive = false): Promise<boolean> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(id)}/discard`, {
    method: "POST",
    keepalive,
  }).catch(() => null);
  return Boolean(res?.ok || res?.status === 404);
}

// Discards sent as the page was left (Discard selected, before Undo's time ran out) can still be on
// their way when the next page asks for the list, which would show those drafts again. Their ids
// are kept for this tab only, and the Import page sends them once more (a discarded draft answers
// 404, which counts as done) before it asks for the list. Only a convenience: the discard itself
// was already sent, so storage that's blocked or cleared changes nothing else.
const LEAVING_KEY = "fennl.import.discardsLeaving";

export function rememberLeavingDiscards(ids: string[]): void {
  if (ids.length === 0) return;
  try {
    sessionStorage.setItem(LEAVING_KEY, JSON.stringify(ids));
  } catch {
    // Not kept: the list may show them until the discard arrives.
  }
}

/** Sends again the discards sent as the last page closed, and waits for them. */
export async function finishLeavingDiscards(): Promise<void> {
  let ids: unknown;
  try {
    ids = JSON.parse(sessionStorage.getItem(LEAVING_KEY) ?? "[]");
    sessionStorage.removeItem(LEAVING_KEY);
  } catch {
    return;
  }
  if (!Array.isArray(ids)) return;
  await Promise.all(
    ids.filter((id): id is string => typeof id === "string").map((id) => discardImportJob(id)),
  );
}

/** The draft went into a recipe the household already had. */
export async function markImportSaved(id: string, recipeId: string): Promise<boolean> {
  const res = await fetch(`/api/import/jobs/${encodeURIComponent(id)}/saved`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ recipeId }),
  }).catch(() => null);
  return Boolean(res?.ok);
}

/** Where a draft's photo is shown from (the server fetches it from the page's site). */
export const inputUrl = (jobId: string, input: number) =>
  `/api/import/jobs/${encodeURIComponent(jobId)}/inputs/${input}`;

/** What to tell people when reading a page didn't work. */
export function importProblemText(problem: ImportProblem): string {
  switch (problem) {
    case "no_recipe":
      return "Fennl couldn't find a recipe in that page.";
    case "ai_import_not_included":
      return "That page doesn't publish its recipe details, so Fennl would have to read it with AI. Reading with AI is part of Premium.";
    case "monthly_limit":
      return "That page needs reading with AI, and this month's AI imports are used up. They start again on the 1st.";
    case "paused":
      return "That page needs reading with AI, which is paused for now. Please try again later.";
    case "ai_unavailable":
      return "Fennl couldn't read that page just now. Please try again in a few minutes.";
    case "page_too_large":
      return "That page is too large to import. Try saving it again as “Webpage, HTML only”.";
    case "import_not_included":
      return "Importing isn't part of your plan.";
    case "daily_limit":
      return "That's as many imports as your plan allows today. Try again tomorrow.";
    case "rate_limited":
      return "That's a lot of pages at once. Wait a minute, then try again.";
    case "offline":
      return "Importing needs a connection. Try again when you're back online.";
    case "invalid_request":
    case "failed":
      return "That page couldn't be imported. Please try again.";
  }
}

/** "Read again" (phase E7): the AI reads the draft's photos or page once more, with a stronger model. */
export async function readAgain(
  id: string,
): Promise<{ job: ImportJobDetail } | { problem: ReadAgainError | "offline" }> {
  let res: Response;
  try {
    res = await fetch(`/api/import/jobs/${encodeURIComponent(id)}/read-again`, { method: "POST" });
  } catch {
    return { problem: "offline" };
  }
  if (res.ok) return { job: (await res.json()) as ImportJobDetail };
  const error = ((await res.json().catch(() => ({}))) as { error?: ReadAgainError }).error;
  return { problem: error ?? "unavailable" };
}

export type ShareFileProblem = "too_large" | "too_many" | "offline" | "failed";

/** Sends a file Fennl couldn't read to Fennl's team, with Send it (U55 part 1). */
export async function shareUnreadableFile(
  file: File,
  reason: SharedFileReason,
  appName: string,
): Promise<{ ok: true } | { problem: ShareFileProblem }> {
  if (file.size > SHARED_FILE_RULES.maxBytes) return { problem: "too_large" };
  const query = new URLSearchParams({ name: file.name || "file", reason });
  if (appName.trim()) query.set("app", appName.trim());
  let res: Response;
  try {
    res = await fetch(`/api/shared-files?${query.toString()}`, {
      method: "POST",
      headers: { "content-type": file.type || "application/octet-stream" },
      body: file,
    });
  } catch {
    return { problem: "offline" };
  }
  if (res.ok) return { ok: true };
  const error = ((await res.json().catch(() => ({}))) as { error?: string }).error;
  return { problem: error === "too_large" || error === "too_many" ? error : "failed" };
}

/** Which photos dropped together make the same recipe (U55 part 2): one quick, free AI look. */
export async function groupPhotoPages(
  smalls: Blob[],
): Promise<PhotoGroupResponse | { problem: PhotoGroupError | "offline" | "failed" }> {
  const photos: PhotoGroupRequest["photos"] = [];
  for (const small of smalls) {
    const bytes = new Uint8Array(await small.arrayBuffer());
    let text = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    photos.push({ image: btoa(text), mediaType: "image/jpeg" });
  }
  let res: Response;
  try {
    res = await fetch("/api/import/photos/group", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ photos }),
    });
  } catch {
    return { problem: "offline" };
  }
  if (res.ok) return (await res.json()) as PhotoGroupResponse;
  const error = ((await res.json().catch(() => ({}))) as { error?: PhotoGroupError }).error;
  return { problem: error ?? "failed" };
}
