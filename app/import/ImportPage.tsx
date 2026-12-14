import { useEffect, useRef, useState } from "react";
import type { ImportJobSummary } from "../../shared/importJobs";
import { googleDocFromShortcut, googleDocId } from "../../shared/googleDocs";
import { linkFromFile } from "../../shared/linkFile";
import {
  extensionOf,
  HEAD_BYTES,
  groupDrop,
  recogniseFile,
  webAddress,
  type ImportGroup,
} from "../../shared/importKinds";
import { IMPORT_LINK_PARAM } from "../../shared/extension";
import { PASTED_TEXT_CHARS } from "../../shared/pastedText";
import { PageHeader } from "../pages/PageHeader";
import { LaptopIcon } from "../recipes/LaptopIcon";
import { LAPTOP_ICONS } from "../recipes/laptopIcons";
import recipes from "../recipes/recipes.module.css";
import { usePointer } from "../recipes/usePointer";
import { ExtensionSetup } from "../extension/SetupCard";
import { ButtonChip, ButtonNotice } from "../extension/ButtonNotice";
import { useButtonProblem } from "../extension/buttonProblem";
import { Link } from "../router";
import { cameraAvailable } from "../scan/camera";
import { useSyncStatus } from "../sync/useSync";
import { finishLeavingDiscards, importJobs } from "./api";
import { queueImport, takeQueued, useQueuedCount, type Incoming } from "./dropQueue";
import styles from "./import.module.css";
import { ImportRow, KindIcon, type ImportRowData } from "./ImportRow";
import { WaitingList } from "./WaitingList";

// The Import page (U55 part 1, owner's choices 2026-12-08; it replaces the six sources of E4 to
// E18): drop anything here or anywhere in Fennl, choose files, or paste, and Fennl works out what
// each one is and hands it to the importer for that kind, a row for each under "Just now" (newest
// first, kept until the page is left), then the drafts waiting for review. Beside the drop area,
// what Fennl can read in five plain groups (no heading since 2026-12-14). A phone has no dragging: Scan pages, Choose photos or
// files, and Paste a recipe, then the same list.

const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

let nextRow = 0;
const rowId = () => `row-${++nextRow}`;

/** A box you type in, which takes pasted words itself. */
const typingTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest("input, textarea, [contenteditable='true'], .cm-content") !== null;

/** Works out what each file is and makes the rows, in the order they came. */
async function rowsFor(items: Incoming[]): Promise<ImportRowData[]> {
  const rows: ImportRowData[] = [];
  for (const item of items) {
    if (item.kind === "text") {
      rows.push({ id: rowId(), kind: "text", files: [], text: item.text });
      continue;
    }
    if (item.kind === "link") {
      // A Google Doc's link comes in as the doc, through the extension (U55 part 4).
      rows.push({
        id: rowId(),
        kind: googleDocId(item.url) ? "gdoc" : "link",
        files: [],
        url: item.url,
      });
      continue;
    }
    const recognised = await Promise.all(
      item.files.map(async (file) => ({
        file,
        recognised: recogniseFile({
          name: file.name,
          type: file.type,
          size: file.size,
          head: new Uint8Array(
            await file
              .slice(0, HEAD_BYTES)
              .arrayBuffer()
              .catch(() => new ArrayBuffer(0)),
          ),
        }),
      })),
    );
    for (const group of groupDrop(recognised) as ImportGroup<File>[]) {
      // A link file holds only a page's address: a link's row, as if it had been pasted (U55 part 3).
      const [only] = group.files;
      // A .gdoc shortcut holds only the doc's id (U55 part 4).
      if (group.kind === "gdoc" && only) {
        const url = googleDocFromShortcut(
          new Uint8Array(await only.arrayBuffer().catch(() => new ArrayBuffer(0))),
        );
        rows.push(
          url
            ? { id: rowId(), kind: "gdoc", files: [only], url }
            : { id: rowId(), kind: "gdoc", files: [only] },
        );
        continue;
      }
      if (group.kind === "link" && only) {
        const url = linkFromFile(
          extensionOf(only.name),
          new Uint8Array(await only.arrayBuffer().catch(() => new ArrayBuffer(0))),
        );
        rows.push(
          url
            ? { id: rowId(), kind: "link", files: [], url }
            : { id: rowId(), kind: "link", files: group.files },
        );
        continue;
      }
      rows.push(
        group.reason
          ? { id: rowId(), kind: group.kind, reason: group.reason, files: group.files }
          : { id: rowId(), kind: group.kind, files: group.files },
      );
    }
  }
  return rows;
}

export function ImportPage() {
  const [jobs, setJobs] = useState<ImportJobSummary[] | null>(null);
  const [rows, setRows] = useState<ImportRowData[]>([]);
  const [pasted, setPasted] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const pasteBox = useRef<HTMLTextAreaElement>(null);
  const pasteButton = useRef<HTMLButtonElement>(null);
  const laptop = usePointer();
  const status = useSyncStatus();
  const queued = useQueuedCount();
  // Fennl's button needing something, in a line or (after Not now) a chip by the title (U60).
  const button = useButtonProblem();
  // This visit's import run, written on recipes that save by themselves (U55 part 2), so "See
  // what was imported" shows just those; how many saved.
  const [run] = useState(() => new Date().toISOString());
  // Drafts that saved by themselves: kept out of the waiting list even before the save reaches
  // the account (the list may be fetched first).
  const [savedJobs, setSavedJobs] = useState<ReadonlySet<string>>(() => new Set());

  const load = () =>
    void finishLeavingDiscards()
      .then(() => importJobs())
      .then((list) => {
        setJobs(list ?? []);
      });
  useEffect(load, []);

  // A link right-clicked with "Import to Fennl" in the extension (U55 part 5) arrives as
  // /import?link=…: read as a pasted link is, and the address put back to /import.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const link = params.get(IMPORT_LINK_PARAM);
    if (link === null) return;
    history.replaceState(history.state, "", "/import");
    const url = webAddress(link);
    if (url) queueImport({ kind: "link", url });
  }, []);

  // What was dropped or chosen (here or on another page), a row each.
  useEffect(() => {
    const items = takeQueued();
    if (items.length === 0) return;
    // Taken once (React may run this twice): the rows are made whatever happens meanwhile.
    void rowsFor(items).then((made) => setRows((before) => [...made, ...before]));
  }, [queued]);

  // ⌘V (Ctrl+V) anywhere on the page but a box you type in: text, a link, or a copied screenshot.
  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      if (typingTarget(event.target) || !event.clipboardData) return;
      const files = [...event.clipboardData.files];
      if (files.length > 0) {
        event.preventDefault();
        queueImport({ kind: "files", files });
        return;
      }
      const text = event.clipboardData.getData("text/plain").trim();
      if (!text) return;
      event.preventDefault();
      const url = webAddress(text);
      queueImport(url ? { kind: "link", url } : { kind: "text", text });
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, []);

  /** Closes the paste box, forgetting what was typed, and gives focus back to its button. */
  const closePaste = () => {
    setPasteOpen(false);
    setPasted("");
    requestAnimationFrame(() => pasteButton.current?.focus());
  };

  const readPasted = () => {
    const text = pasted.trim();
    if (!text) return;
    const url = webAddress(text);
    queueImport(url ? { kind: "link", url } : { kind: "text", text });
    setPasted("");
    setPasteOpen(false);
  };

  const choose = (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    input.value = "";
    if (files.length > 0) queueImport({ kind: "files", files });
  };

  // Free: reading photos and most documents uses the AI, which is Premium (owner's choice
  // 2026-12-08: tagged, clearly laid-out documents still import free).
  const free = status.photos?.enabled === false;

  const chooseInput = (
    <input
      type="file"
      className="visually-hidden"
      multiple
      data-import-choose=""
      onChange={(event) => choose(event.currentTarget)}
    />
  );

  // The paste box (U55): under the drop area on a computer, under its own button on a phone.
  const pasteForm = (
    <div id="import-paste-form" className={`${styles.pasteForm} ${laptop ? styles.pasteOpen : ""}`}>
      <label htmlFor="import-paste" className="visually-hidden">
        Recipe text
      </label>
      <textarea
        ref={pasteBox}
        id="import-paste"
        className={styles.pasteBox}
        value={pasted}
        maxLength={PASTED_TEXT_CHARS}
        placeholder="Paste the recipe here"
        onChange={(event) => setPasted(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            closePaste();
          }
        }}
      />
      <div className={styles.pasteRow}>
        <button
          type="button"
          className={`${recipes.primary} ${styles.ink}`}
          disabled={pasted.trim().length === 0}
          onClick={readPasted}
        >
          Read this recipe
        </button>
        <button
          type="button"
          className={`${recipes.secondary} ${styles.plain}`}
          onClick={closePaste}
        >
          Cancel
        </button>
      </div>
    </div>
  );

  return (
    <div className={styles.importPage}>
      <PageHeader
        title="Import"
        aside={
          button.problem && button.shrunk ? (
            <ButtonChip problem={button.problem} onOpen={button.open} />
          ) : null
        }
      />
      {/* Fennl's button, once set up only when something about it needs fixing (U60). */}
      {button.problem && !button.shrunk ? (
        <ButtonNotice problem={button.problem} onLater={button.shrink} />
      ) : null}
      {/* Setting up Fennl's button for websites (U60), until it's done or put off. */}
      <ExtensionSetup />

      {laptop ? (
        <div className={styles.dropArea} data-import-drop="">
          <div className={styles.dropTop}>
            <svg className={styles.dropIcon} viewBox="0 0 48 48" aria-hidden="true">
              <path d="M14 30h-2a8 8 0 0 1-1-15.9A12 12 0 0 1 34 12a9 9 0 0 1 2 18h-2" />
              <path d="M24 22v18M17 29l7-7 7 7" />
            </svg>
            <div className={styles.dropWords}>
              {/* Friendly and familiar, in as few words as needed (owner's wording 2026-12-14). */}
              <h2 className={styles.dropTitle}>Drop your recipes. Anywhere.</h2>
              <p className={styles.dropSub}>
                Fennl recognizes them automatically. Tough-to-read recipes will appear below for
                your approval.
              </p>
            </div>
            <div className={styles.dropButtons}>
              <label className={`${recipes.secondary} ${styles.quiet} ${styles.accentWords}`}>
                {chooseInput}
                <LaptopIcon path={LAPTOP_ICONS.upload} />
                Choose files…
              </label>
              <button
                ref={pasteButton}
                type="button"
                className={`${recipes.secondary} ${styles.quiet}`}
                aria-expanded={pasteOpen}
                aria-controls={pasteOpen ? "import-paste-form" : undefined}
                onClick={() => {
                  if (pasteOpen) {
                    closePaste();
                    return;
                  }
                  setPasteOpen(true);
                  requestAnimationFrame(() => pasteBox.current?.focus());
                }}
              >
                Paste a recipe <kbd className={styles.kbd}>{MAC ? "⌘V" : "Ctrl+V"}</kbd>
              </button>
            </div>
          </div>
          <WhatFennlReads free={free} />
        </div>
      ) : null}
      {laptop ? null : (
        <>
          <div className={styles.phoneButtons}>
            {cameraAvailable() ? (
              <button
                type="button"
                className={styles.bigButton}
                onClick={() =>
                  setRows((before) => [
                    { id: rowId(), kind: "photo", files: [], scan: true },
                    ...before,
                  ])
                }
              >
                <span className={styles.bigIcon} aria-hidden="true">
                  <KindIcon path={LAPTOP_ICONS.import} />
                </span>
                <span>
                  <strong>Scan pages</strong>
                  <span>Recipe cards or cookbook pages, with the camera</span>
                </span>
              </button>
            ) : (
              // No live camera here: the phone's own camera, a photo at a time.
              <label className={styles.bigButton}>
                <input
                  type="file"
                  className="visually-hidden"
                  accept="image/*"
                  capture="environment"
                  onChange={(event) => choose(event.currentTarget)}
                />
                <span className={styles.bigIcon} aria-hidden="true">
                  <KindIcon path={LAPTOP_ICONS.import} />
                </span>
                <span>
                  <strong>Scan pages</strong>
                  <span>Recipe cards or cookbook pages, with the camera</span>
                </span>
              </label>
            )}
            <label className={styles.bigButton}>
              {chooseInput}
              <span className={styles.bigIcon} aria-hidden="true">
                <KindIcon path={LAPTOP_ICONS.doc} />
              </span>
              <span>
                <strong>Choose photos or files</strong>
                <span>Fennl recognizes them automatically</span>
              </span>
            </label>
            <button
              ref={pasteButton}
              type="button"
              className={styles.bigButton}
              aria-expanded={pasteOpen}
              aria-controls={pasteOpen ? "import-paste-form" : undefined}
              onClick={() => {
                if (pasteOpen) {
                  closePaste();
                  return;
                }
                setPasteOpen(true);
                requestAnimationFrame(() => pasteBox.current?.focus());
              }}
            >
              <span className={styles.bigIcon} aria-hidden="true">
                <KindIcon path={LAPTOP_ICONS.paste} />
              </span>
              <span>
                <strong>Paste a recipe</strong>
                <span>Text you copied from a message or note</span>
              </span>
            </button>
            {pasteOpen ? pasteForm : null}
          </div>
          <WhatFennlReads free={free} />
        </>
      )}

      {/* On a phone the paste box opens under its button, so it stays on the screen. */}
      {laptop && pasteOpen ? pasteForm : null}

      {rows.length > 0 ? (
        <section className={styles.justNow} aria-labelledby="import-just-now">
          <h2 id="import-just-now" className={styles.justNowTitle}>
            Just now
          </h2>
          <ul className={styles.rows}>
            {rows.map((row) => (
              <ImportRow
                key={row.id}
                row={row}
                run={run}
                onFound={load}
                onSaved={(ids) => setSavedJobs((before) => new Set([...before, ...ids]))}
                onDismiss={() => setRows((before) => before.filter((r) => r.id !== row.id))}
              />
            ))}
          </ul>
          {savedJobs.size > 0 ? (
            <p className={styles.seeImported}>
              <Link href={`/?import=${encodeURIComponent(run)}`}>See what was imported</Link>
            </p>
          ) : null}
        </section>
      ) : null}

      {jobs ? (
        <WaitingList
          jobs={jobs.filter((job) => !savedJobs.has(job.id))}
          update={(change) => setJobs((before) => (before ? change(before) : before))}
          reading={false}
          paused={laptop && pasteOpen}
        />
      ) : null}
    </div>
  );
}

/** What Fennl can read, in five plain groups (owner's choices 2026-12-08: plain names). */
function WhatFennlReads({ free }: { free: boolean }) {
  const groups: { icon: string; name: string; words: string; premium?: boolean }[] = [
    {
      icon: LAPTOP_ICONS.globe,
      name: "Websites",
      // "A link" joins when links are read through the extension (U55 part 4).
      words: "Click the Fennl button in your browser.",
    },
    {
      icon: LAPTOP_ICONS.paprika,
      name: "Recipe apps",
      words: "Your Paprika, Mela or Crouton library.",
    },
    {
      icon: LAPTOP_ICONS.import,
      name: "Photos and screenshots",
      words: "Recipe cards, cookbook pages, anything your camera can read.",
      premium: free,
    },
    {
      icon: LAPTOP_ICONS.doc,
      name: "Documents",
      // Google Docs and LibreOffice join with U55 parts 3 and 4.
      words: free
        ? "PDF, Word, LibreOffice, text files, even a Google Docs link. Clearly laid-out ones import free."
        : "PDF, Word, LibreOffice, text files, even a Google Docs link.",
      premium: free,
    },
    {
      icon: LAPTOP_ICONS.paste,
      name: "Copied text",
      words: "Just paste it. No text box necessary.",
    },
  ];
  return (
    <section className={styles.reads} aria-labelledby="import-reads">
      {/* Named for screen readers only: the list speaks for itself (owner's choice 2026-12-14). */}
      <h2 id="import-reads" className="visually-hidden">
        What Fennl can read
      </h2>
      <ul className={styles.readsList}>
        {groups.map((group) => (
          <li key={group.name}>
            <span className={styles.readsIcon} aria-hidden="true">
              <KindIcon path={group.icon} />
            </span>
            <span>
              <strong>{group.name}</strong>
              {/* On its own line under the name (owner's choice 2026-12-14), so the names stay
                  on one line beside each other. */}
              {group.premium ? (
                <span className={styles.premiumLine}>
                  <span className={styles.premiumTag}>Premium</span>
                </span>
              ) : null}
              <span className={styles.readsWords}>{group.words}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
