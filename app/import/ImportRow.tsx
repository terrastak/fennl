import { useEffect, useId, useRef, useState } from "react";
import type { ImportJobSummary } from "../../shared/importJobs";
import { extensionOf, type ImportKind, type UnreadableReason } from "../../shared/importKinds";
import type { ExtensionLinkAnswer } from "../../shared/extension";
import { mhtmlPage, webarchivePage } from "../../shared/savedPage";
import { askExtension, useExtension } from "../extension/useExtension";
import { SHARED_FILE_RULES, type SharedFileReason } from "../../shared/sharedFiles";
import { PdfImport } from "../pdf/PdfImport";
import { LAPTOP_ICONS } from "../recipes/laptopIcons";
import recipes from "../recipes/recipes.module.css";
import { Link } from "../router";
import { PhotoImport } from "../scan/PhotoImport";
import {
  importPastedText,
  importProblemText,
  importWebPage,
  pastedProblemText,
  shareUnreadableFile,
  type ShareFileProblem,
} from "./api";
import { removeImported, useAutoSave, type AutoSaved } from "./autoSave";
import { DocumentImport } from "./DocumentImport";
import styles from "./import.module.css";
import { PaprikaImport } from "./PaprikaImport";

// One thing brought to Fennl, as a row under "Just now" on the Import page (U55 part 1, owner's
// choices 2026-12-08): what Fennl took it for, and only what needs the person. Each kind is handed
// to the importer Fennl already had for it; once it's read, the row says what came of it.

/** An icon drawn on every screen size (LaptopIcon's are laptop-only), for the page's own boxes. */
export function KindIcon({ path }: { path: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

/** A row's kind: a kind of file, or text or a link pasted or dropped. */
export type RowKind = ImportKind | "text" | "link";

export interface ImportRowData {
  id: string;
  kind: RowKind;
  reason?: UnreadableReason;
  files: File[];
  text?: string;
  url?: string;
  /** A phone's Scan pages: the camera at once. */
  scan?: boolean;
}

/** What came of a row once read: what saved by itself, and what waits for review. */
type Outcome = AutoSaved | null;

const CANT_READ: Record<UnreadableReason, string> = {
  doc: "This is an older Word file. Open it in Word and save it as a Word Document (.docx), then drop that here.",
  pages: "In Pages, choose File › Export To › Word, then drop the .docx file here.",
  odt: "Fennl doesn't read LibreOffice files yet. In LibreOffice, choose File › Save As and pick Word (.docx), then drop that here.",
  empty: "This file is empty.",
  unknown: "Fennl can't read this kind of file yet.",
};

const UNREADABLE_LABEL: Record<UnreadableReason, string> = {
  doc: "Older Word file",
  pages: "Apple Pages",
  odt: "LibreOffice file",
  empty: "Empty file",
  unknown: "File",
};

const DOCUMENT_LABEL: Record<string, string> = {
  docx: "Word document",
  doc: "Older Word document",
  odt: "LibreOffice document",
  rtf: "Rich Text",
  txt: "Text file",
  text: "Text file",
  md: "Markdown",
  markdown: "Markdown",
};

/** The row's name: the file's, or what was pasted. */
function rowName(row: ImportRowData): string {
  if (row.kind === "text") return "Copied text";
  if (row.kind === "link") return row.url ?? row.files[0]?.name ?? "A link";
  if (row.kind === "gdoc") return row.files[0]?.name ?? row.url ?? "A Google Doc";
  if (row.kind === "photo") {
    if (row.files.length === 0) return "Scanned pages";
    return row.files.length === 1
      ? (row.files[0]?.name ?? "A photo")
      : `${row.files.length} photos`;
  }
  return row.files[0]?.name ?? "A file";
}

/** What Fennl took the row for, in a few words. */
function rowKindLabel(row: ImportRowData): string {
  switch (row.kind) {
    case "paprika":
      return "Paprika library";
    case "mela":
      return "Mela library";
    case "crouton":
      return "Crouton export";
    case "pdf":
      return "PDF";
    case "document":
      return DOCUMENT_LABEL[extensionOf(row.files[0]?.name ?? "")] ?? "Document";
    case "webpage":
      return "Saved web page";
    case "photo":
      return row.files.length === 1 ? "Photo" : "Photos";
    case "text":
      return "Pasted";
    case "link":
      return "Link";
    case "gdoc":
      return "Google Doc";
    case "unreadable":
      return UNREADABLE_LABEL[row.reason ?? "unknown"];
  }
}

const ICON: Record<RowKind, string> = {
  paprika: LAPTOP_ICONS.paprika,
  mela: LAPTOP_ICONS.book,
  crouton: LAPTOP_ICONS.book,
  pdf: LAPTOP_ICONS.pdf,
  document: LAPTOP_ICONS.doc,
  webpage: LAPTOP_ICONS.globe,
  photo: LAPTOP_ICONS.import,
  text: LAPTOP_ICONS.paste,
  link: LAPTOP_ICONS.link,
  gdoc: LAPTOP_ICONS.doc,
  unreadable: LAPTOP_ICONS.warning,
};

/** The accessible name: what kind of import, then which. */
const REGION: Record<RowKind, string> = {
  paprika: "From Paprika",
  mela: "From Mela",
  crouton: "From Crouton",
  pdf: "From a PDF",
  document: "From a file",
  webpage: "From a saved web page",
  photo: "From photos or screenshots",
  text: "From copied text",
  link: "From a link",
  gdoc: "From Google Docs",
  unreadable: "Can't read",
};

export function ImportRow({
  row,
  run,
  onFound,
  onSaved,
  onDismiss,
}: {
  row: ImportRowData;
  /** The Import page's run, written on recipes that save by themselves (`?import=`). */
  run?: string;
  /** Drafts were made: the waiting list is loaded again. */
  onFound(): void;
  /** Drafts saved by themselves (U55 part 2), for "See what was imported". */
  onSaved?(jobIds: string[]): void;
  onDismiss(): void;
}) {
  const [outcome, setOutcome] = useState<Outcome>(null);
  const autoSave = useAutoSave(run);
  const found = (jobs: ImportJobSummary[]) => {
    void autoSave(jobs).then((result) => {
      setOutcome(result);
      if (result.saved.length > 0) onSaved?.(result.saved.map((saved) => saved.jobId));
      onFound();
    });
  };
  const name = rowName(row);
  const done = outcome !== null;
  const unreadable = row.kind === "unreadable";

  return (
    <li className={styles.importRow} data-kind={row.kind}>
      <section aria-label={`${REGION[row.kind]}: ${name}`}>
        <div className={styles.rowHead}>
          <span className={styles.rowIcon} aria-hidden="true">
            <KindIcon path={ICON[row.kind]} />
          </span>
          <p className={styles.rowName}>
            <span className={styles.rowTitle}>{name}</span>{" "}
            <span className={styles.rowKind}>{rowKindLabel(row)}</span>
            {done ? (
              outcome.waiting.length > 0 ? (
                <span className={styles.rowState} data-state="review">
                  Waiting for review
                </span>
              ) : (
                <span className={styles.rowState} data-state="saved">
                  Saved
                </span>
              )
            ) : unreadable ? (
              <span className={styles.rowState} data-state="problem">
                Can&rsquo;t read
              </span>
            ) : null}
          </p>
          {done || unreadable || row.kind === "link" ? (
            <button
              type="button"
              className={`${recipes.secondary} ${styles.plain}`}
              onClick={onDismiss}
            >
              Dismiss
            </button>
          ) : null}
        </div>
        <div className={styles.rowBody}>
          {done ? <FoundLines outcome={outcome} /> : <RowReader row={row} onFound={found} />}
        </div>
      </section>
    </li>
  );
}

/** What a row came to: the recipes saved, each with Undo, then what waits for review. */
function FoundLines({ outcome }: { outcome: AutoSaved }) {
  return (
    <>
      {outcome.saved.map((recipe) => (
        <SavedLine key={recipe.recipeId} recipe={recipe} />
      ))}
      {outcome.waiting.length > 0 ? <FoundLine jobs={outcome.waiting} /> : null}
    </>
  );
}

/** A recipe that saved by itself: open it, or Undo, which removes it completely. */
function SavedLine({ recipe }: { recipe: AutoSaved["saved"][number] }) {
  const [state, setState] = useState<"saved" | "removing" | "removed" | "failed">("saved");
  const undo = async () => {
    setState("removing");
    setState((await removeImported(recipe.recipeId)) ? "removed" : "failed");
  };
  if (state === "removed") {
    return (
      <p role="status" className={styles.rowNote}>
        Removed <strong>{recipe.title}</strong>.
      </p>
    );
  }
  return (
    <p className={styles.rowNote}>
      Saved <Link href={`/recipes/${recipe.recipeId}`}>{recipe.title}</Link>.{" "}
      <button
        type="button"
        className={styles.inlineButton}
        disabled={state === "removing"}
        aria-label={`Undo: remove ${recipe.title}`}
        onClick={() => void undo()}
      >
        Undo
      </button>
      {state === "failed" ? (
        <span role="alert" className={styles.problem}>
          {" "}
          That didn&rsquo;t undo. Try again.
        </span>
      ) : null}
    </p>
  );
}

/** Drafts waiting for review: the one to review, or how many are waiting below. */
function FoundLine({ jobs }: { jobs: ImportJobSummary[] }) {
  const [only] = jobs;
  if (jobs.length === 1 && only) {
    return (
      <p className={styles.rowNote}>
        Found <strong>{only.title || "a recipe"}</strong>.{" "}
        <Link href={`/import/${only.id}`}>Review</Link>
      </p>
    );
  }
  return (
    <p className={styles.rowNote}>
      Found {jobs.length} recipes. They&rsquo;re waiting for review below.
    </p>
  );
}

/** The importer for the row's kind. */
function RowReader({
  row,
  onFound,
}: {
  row: ImportRowData;
  onFound(jobs: ImportJobSummary[]): void;
}) {
  switch (row.kind) {
    case "paprika":
    case "mela":
    case "crouton":
      return <PaprikaImport start={row.files} app={row.kind} />;
    case "pdf":
      return <PdfImport start={row.files} onImported={onFound} />;
    case "document":
      return <DocumentImport start={row.files} onImported={(jobs) => onFound(jobs)} />;
    case "photo":
      return row.scan ? (
        <PhotoImport scan onImported={onFound} />
      ) : (
        <PhotoImport start={row.files} onImported={onFound} />
      );
    case "webpage":
      return <PageReader file={row.files[0]} onFound={onFound} />;
    case "text":
      return <TextReader text={row.text ?? ""} onFound={onFound} />;
    case "link":
      // A link file holding no web page's address (rowsFor turns the rest into links, U55 part 3).
      if (!row.url) {
        return <p className={styles.rowNote}>This link file holds no web page&rsquo;s address.</p>;
      }
      return <LinkReader url={row.url} onFound={onFound} />;
    case "gdoc":
      return row.url ? (
        <GoogleDocReader url={row.url} onFound={onFound} />
      ) : (
        <p className={styles.rowNote}>This shortcut doesn&rsquo;t say which Google Doc it is.</p>
      );
    case "unreadable": {
      const reason = row.reason ?? "unknown";
      const file = row.files[0];
      return (
        <>
          {reason === "unknown" ? null : <p className={styles.rowNote}>{CANT_READ[reason]}</p>}
          {reason === "empty" || !file ? null : <ShareOffer file={file} reason={reason} />}
        </>
      );
    }
  }
}

const SHARE_PROBLEM: Record<ShareFileProblem, string> = {
  too_large: "This file is too large to send (50 MB at most).",
  too_many: "You’ve sent Fennl 10 files today. Try again tomorrow.",
  offline: "Fennl couldn’t reach the server. Check your connection and try again.",
  failed: "That didn’t send. Try again.",
};

/**
 * Asks to send a file Fennl can't read to Fennl's team, so its kind can be added (U55 part 1,
 * owner's choices 2026-12-08): Send it or No thanks, and which app made it if the person knows.
 */
function ShareOffer({ file, reason }: { file: File; reason: SharedFileReason }) {
  const appId = useId();
  const [state, setState] = useState<"asking" | "sending" | "sent" | "declined">("asking");
  const [appName, setAppName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const send = async () => {
    setState("sending");
    setProblem(null);
    const result = await shareUnreadableFile(file, reason, appName);
    if ("ok" in result) {
      setState("sent");
      return;
    }
    setProblem(SHARE_PROBLEM[result.problem]);
    setState("asking");
  };

  if (state === "declined") return null;
  if (state === "sent") {
    return (
      <p role="status" className={styles.rowNote}>
        Sent. Thank you: we&rsquo;ll email you if Fennl learns to read it.
      </p>
    );
  }
  const question =
    reason === "unknown"
      ? "Fennl can’t read this kind of file yet. Send it to Fennl so we can add it?"
      : "Or send it to Fennl so we can add this kind of file?";
  return (
    <div className={styles.shareOffer} data-share-offer>
      <p className={styles.rowNote}>
        {question} Only Fennl&rsquo;s team will look at it, and it may include your recipes.
      </p>
      <div className={styles.shareTools}>
        <label className={styles.shareApp} htmlFor={appId}>
          Which app made it? <span className={styles.optional}>(optional)</span>
        </label>
        <div className={styles.shareRow}>
          <input
            id={appId}
            className={recipes.input}
            value={appName}
            maxLength={SHARED_FILE_RULES.appChars}
            autoComplete="off"
            onChange={(event) => setAppName(event.target.value)}
          />
          <button
            type="button"
            className={recipes.secondary}
            disabled={state === "sending"}
            onClick={() => void send()}
          >
            {state === "sending" ? "Sending…" : "Send it"}
          </button>
          <button
            type="button"
            className={`${recipes.secondary} ${styles.plain}`}
            disabled={state === "sending"}
            onClick={() => setState("declined")}
          >
            No thanks
          </button>
        </div>
      </div>
      {problem ? (
        <p role="alert" className={styles.problem}>
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** Reads once: a status while it works, then the reason if nothing came of it. */
function useReading(read: () => Promise<{ jobs: ImportJobSummary[] } | { problem: string }>) {
  const [state, setState] = useState<{ working: boolean; problem: string | null }>({
    working: true,
    problem: null,
  });
  const [readOnce] = useState(() => read);
  useEffect(() => {
    let live = true;
    void readOnce().then((result) => {
      if (!live) return;
      setState({ working: false, problem: "problem" in result ? result.problem : null });
    });
    return () => {
      live = false;
    };
  }, [readOnce]);
  return state;
}

/** A web page saved from a browser, read as the extension reads a page. */
function PageReader({
  file,
  onFound,
}: {
  file: File | undefined;
  onFound(jobs: ImportJobSummary[]): void;
}) {
  const state = useReading(async () => {
    if (!file) return { problem: "That file couldn't be opened." };
    // Safari's and Chrome's one-file pages are opened into the page and its address (U55 part 3).
    const ending = extensionOf(file.name);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const page =
      ending === "webarchive"
        ? webarchivePage(bytes)
        : ending === "mhtml" || ending === "mht"
          ? mhtmlPage(bytes)
          : { html: new TextDecoder().decode(bytes), url: null };
    if (!page) return { problem: "That saved page couldn't be opened. Try saving it again." };
    const result = await importWebPage(page.html, page.url);
    if ("problem" in result) return { problem: importProblemText(result.problem) };
    onFound(result.jobs);
    return { jobs: result.jobs };
  });
  return <ReadingState {...state} />;
}

/** Text pasted on the page, read as Paste a recipe reads it. */
function TextReader({ text, onFound }: { text: string; onFound(jobs: ImportJobSummary[]): void }) {
  const state = useReading(async () => {
    const result = await importPastedText(text);
    if ("problem" in result) return { problem: pastedProblemText(result.problem) };
    onFound(result.jobs);
    return { jobs: result.jobs };
  });
  return <ReadingState {...state} />;
}

function ReadingState({ working, problem }: { working: boolean; problem: string | null }) {
  if (working) {
    return (
      <p role="status" className={styles.rowNote}>
        Reading. This can take up to a minute.
      </p>
    );
  }
  return problem ? (
    <p role="alert" className={styles.problem}>
      {problem}
    </p>
  ) : null;
}

/** What to say about a link the extension couldn't read, by its problem. */
function linkProblemText(problem: string): string {
  switch (problem) {
    case "unreadable":
      return "Fennl’s extension couldn’t open that page. Open it and click the Fennl button in your browser.";
    case "fennl_page":
      return "That’s a page of Fennl’s own.";
    case "not_a_page":
      return "That isn’t a web page’s address.";
    default:
      return importProblemText(problem as Parameters<typeof importProblemText>[0]);
  }
}

/**
 * A link pasted or dropped (U55 part 4, owner's choice 2026-12-08): read through Fennl's button
 * in the browser, which opens the page out of sight, reads it as the browser shows it and closes
 * it. Until the button is ready, the row says what's needed, with the page to open by hand.
 */
function LinkReader({ url, onFound }: { url: string; onFound(jobs: ImportJobSummary[]): void }) {
  const extension = useExtension();
  const ready = extension.kind === "ready";
  const anySite = ready && extension.state.anySite;
  const [state, setState] = useState<{ working: boolean; problem: string | null }>({
    working: false,
    problem: null,
  });
  const started = useRef(false);
  useEffect(() => {
    if (!anySite || started.current) return;
    started.current = true;
    setState({ working: true, problem: null });
    void askExtension({ what: "importLink", url }, 90_000).then((answer) => {
      const result = answer as ExtensionLinkAnswer | null;
      if (result && "jobs" in result) {
        setState({ working: false, problem: null });
        onFound(result.jobs);
        return;
      }
      setState({ working: false, problem: linkProblemText(result?.problem ?? "unreadable") });
    });
  }, [anySite, url, onFound]);

  const openPage = (
    <a href={url} target="_blank" rel="noopener noreferrer">
      Open the page
    </a>
  );
  if (state.working) {
    return (
      <p role="status" className={styles.rowNote}>
        Reading the page with Fennl&rsquo;s extension. This can take up to a minute.
      </p>
    );
  }
  if (state.problem) {
    return (
      <p role="alert" className={styles.problem}>
        {state.problem} {openPage}
      </p>
    );
  }
  if (ready) {
    return (
      <p className={styles.rowNote}>
        To read links, Fennl&rsquo;s extension needs your permission to open pages.{" "}
        <button
          type="button"
          className={styles.inlineButton}
          onClick={() => void askExtension({ what: "allowSites" })}
        >
          Allow it
        </button>
      </p>
    );
  }
  if (extension.kind === "checking") {
    return (
      <p role="status" className={styles.rowNote}>
        Asking Fennl&rsquo;s extension…
      </p>
    );
  }
  const need =
    extension.kind === "none"
      ? "Fennl reads links with its extension in your browser."
      : extension.kind === "out_of_date"
        ? "Fennl’s extension needs updating to read links."
        : "Connect Fennl’s extension to your account to read links.";
  return (
    <p className={styles.rowNote}>
      {need}{" "}
      {extension.kind === "out_of_date" ? null : (
        <>
          <Link href="/connect-extension">
            {extension.kind === "none" ? "Add Fennl’s extension" : "Connect it"}
          </Link>{" "}
          or{" "}
        </>
      )}
      {openPage}
    </p>
  );
}

const GOOGLE_DOC_PROBLEM: Record<string, string> = {
  signed_out:
    "Google didn’t give Fennl’s extension this doc. Check you’re signed in to Google in this browser with an account that can open it.",
  not_found: "Google couldn’t find this doc.",
  too_large: "This doc is larger than 20 MB.",
  offline: "Fennl’s extension couldn’t reach Google. Check your connection and try again.",
};

/**
 * A Google Doc (U55 part 4, owner's choice 2026-12-08): fetched as a Word file by Fennl's button in
 * the browser with the person's own Google sign-in, then read as any Word file. Without the
 * button ready, the row says how to download it as Word.
 */
function GoogleDocReader({
  url,
  onFound,
}: {
  url: string;
  onFound(jobs: ImportJobSummary[]): void;
}) {
  const extension = useExtension();
  const anySite = extension.kind === "ready" && extension.state.anySite;
  // The file goes in a list kept in state: DocumentImport reads each list it's given once, so a
  // new list on every drawing read the doc again each time (a draft twice, 2026-12-08).
  const [state, setState] = useState<{
    files: File[] | null;
    problem: string | null;
    working: boolean;
  }>({ files: null, problem: null, working: false });
  const started = useRef(false);
  useEffect(() => {
    if (!anySite || started.current) return;
    started.current = true;
    setState({ files: null, problem: null, working: true });
    void askExtension({ what: "googleDoc", url }, 60_000).then((answer) => {
      const result = answer as { name?: string; base64?: string; problem?: string } | null;
      if (result?.base64) {
        const bytes = Uint8Array.from(atob(result.base64), (c) => c.charCodeAt(0));
        const name = result.name?.toLowerCase().endsWith(".docx")
          ? result.name
          : `${result.name ?? "Google Doc"}.docx`;
        setState({ files: [new File([bytes], name)], problem: null, working: false });
        return;
      }
      setState({
        files: null,
        problem:
          GOOGLE_DOC_PROBLEM[result?.problem ?? ""] ?? "Fennl’s extension couldn’t get this doc.",
        working: false,
      });
    });
  }, [anySite, url]);

  if (state.files) return <DocumentImport start={state.files} onImported={onFound} />;
  const byHand = (
    <>
      Or, in Google Docs, choose <strong>File › Download › Microsoft Word (.docx)</strong> and drop
      that here.
    </>
  );
  if (state.working) {
    return (
      <p role="status" className={styles.rowNote}>
        Getting the doc from Google with Fennl&rsquo;s extension…
      </p>
    );
  }
  if (state.problem) {
    return (
      <p role="alert" className={styles.problem}>
        {state.problem} {byHand}
      </p>
    );
  }
  if (extension.kind === "ready") {
    return (
      <p className={styles.rowNote}>
        To get Google Docs, Fennl&rsquo;s extension needs your permission to open pages.{" "}
        <button
          type="button"
          className={styles.inlineButton}
          onClick={() => void askExtension({ what: "allowSites" })}
        >
          Allow it
        </button>{" "}
        {byHand}
      </p>
    );
  }
  return (
    <p className={styles.rowNote}>
      Fennl gets Google Docs with its extension in your browser.{" "}
      {extension.kind === "none" ? (
        <>
          <Link href="/connect-extension">Add Fennl&rsquo;s extension</Link>.{" "}
        </>
      ) : null}
      {byHand}
    </p>
  );
}
