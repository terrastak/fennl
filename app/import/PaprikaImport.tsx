import { useEffect, useRef, useState } from "react";
import { useStartOnce } from "./startOnce";
import type { Entitlements } from "../../shared/entitlements";
import {
  PaprikaFileError,
  bufferedSource,
  type ByteSource,
  type PaprikaFileProblem,
} from "../../shared/paprikaFile";
import { formatBytes } from "../pages/plan";
import recipes from "../recipes/recipes.module.css";
import { Link } from "../router";
import { activeSyncClient, useCategoryTree, useSyncStatus } from "../sync/useSync";
import styles from "./import.module.css";
import { LAPTOP_ICONS } from "../recipes/laptopIcons";
import { SourceCard, SourceIcon, UploadIcon } from "./SourceRow";
import {
  planPaprika,
  previewPaprika,
  type PaprikaItem,
  type PaprikaPlan,
  type PaprikaPreview,
  type TrashChoice,
} from "./paprikaImport";
import { dismissPaprikaRun, paprikaRunning, startPaprikaRun, usePaprikaRun } from "./paprikaRun";
import { loadCategoryTree } from "./autoSave";
import { resultText } from "./paprikaText";
import { LIBRARY_APP_INFO, type LibraryApp } from "../../shared/libraryApps";

// "From Paprika" on the Import page (phase E13; spec.md E13). The person chooses the export
// file (in Paprika: File › Export, All Recipes); it's read on this device. Dropped on the Import
// page (U55 part 2, owner's choice 2026-12-08) it imports at once with no question: new recipes
// come in, recipes changed in Paprika since they were imported are updated (the version here kept,
// to compare and put back), and recipes from an earlier import now in Trash stay there; the row
// lists what it found, and what the plan doesn't allow. Its progress shows at the bottom of every
// page (U30, ImportProgress). Choosing the file again imports what isn't in Fennl any more. The old
// card (not embedded) still previews with the choices first. Mela and Crouton libraries
// (spec.md U57) come the same way, dropped on the Import page.

type FileProblem = PaprikaFileProblem;

function fileProblem(problem: FileProblem | null, app: LibraryApp): string {
  const { name, howToExport } = LIBRARY_APP_INFO[app];
  switch (problem) {
    case "not_zip":
      return `This isn't a ${name} export. ${howToExport}`;
    case "not_paprika":
      return `This file has no ${name} recipes in it. ${howToExport}`;
    case "too_many":
      return "This file holds more recipes than Fennl can import at once (20,000).";
    default:
      return `This file looks damaged. Export it from ${name} again and try that.`;
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What a library dropped on the Import page holds, said in its row as it imports (U55 part 2). */
function foundLines(
  preview: PaprikaPreview,
  summary: PaprikaPlan,
  photosOn: boolean,
  maxRecipes: number | null,
): string[] {
  const name = LIBRARY_APP_INFO[preview.app].name;
  const lines: string[] = [];
  if (summary.add.length > 0) lines.push(`${plural(summary.add.length, "new recipe")}.`);
  if (summary.changed.length > 0) {
    lines.push(
      `${plural(summary.changed.length, "recipe")} changed in ${name} ${summary.changed.length === 1 ? "is" : "are"} updated. The version in Fennl now is kept: the recipe’s page lets you compare and put it back.`,
    );
  }
  if (summary.unchanged > 0) {
    lines.push(`${plural(summary.unchanged, "recipe")} already in Fennl, unchanged.`);
  }
  if (summary.needRoom.length > 0) {
    lines.push(
      `${plural(summary.needRoom.length, "more recipe")} won’t fit in your plan${maxRecipes !== null ? ` (${maxRecipes} recipes)` : ""}. Premium has room for them; choose the file again once you have it.`,
    );
  }
  if (summary.inTrash.length > 0) {
    lines.push(
      `${plural(summary.inTrash.length, "recipe")} from an earlier import ${summary.inTrash.length === 1 ? "is" : "are"} in your Trash and ${summary.inTrash.length === 1 ? "stays" : "stay"} there.`,
    );
  }
  if (!photosOn && preview.items.some((item) => item.missingPhotos.length > 0)) {
    lines.push(`Photos stay in ${name}: they’re part of Premium. Every recipe’s text comes in.`);
  }
  if (preview.problems.length > 0) {
    lines.push(
      `${plural(preview.problems.length, "recipe")} couldn’t be read: ${preview.problems.map((p) => p.name).join(", ")}.`,
    );
  }
  return lines;
}

export function PaprikaImport({
  start,
  app = "paprika",
}: {
  /** The file, already chosen on the Import page (U55): no card of its own, it starts on it. */
  start?: File[];
  /** Which app's library: Paprika (the card's), Mela or Crouton. */
  app?: LibraryApp;
} = {}) {
  const appName = LIBRARY_APP_INFO[app].name;
  const embedded = start !== undefined;
  const status = useSyncStatus();
  const latestStatus = useRef(status);
  useEffect(() => {
    latestStatus.current = status;
  });
  const tree = useCategoryTree();
  const [plan, setPlan] = useState<Entitlements | null>(null);
  const [file, setFile] = useState<{ source: ByteSource; name: string } | null>(null);
  const [preview, setPreview] = useState<PaprikaPreview | null>(null);
  const [update, setUpdate] = useState(true);
  /** What to do with each recipe found in Trash, by Paprika's id (owner's choice 2026-12-01). */
  const [trash, setTrash] = useState<ReadonlyMap<string, TrashChoice>>(new Map());
  const [working, setWorking] = useState<string | null>(null);
  // Dropped on the Import page (U55 part 2): imports once read, and what it found stays listed.
  const [found, setFound] = useState<string[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const current = usePaprikaRun();
  const running = current !== null && current.result === null;
  const message: { text: string; problem: boolean } | null = problem
    ? { text: problem, problem: true }
    : current?.result
      ? { text: resultText(current.result, current.app), problem: current.result.stopped !== null }
      : null;
  const messageRef = useRef<HTMLParagraphElement>(null);
  const previewRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    void fetch("/api/entitlements")
      .then((res) => (res.ok ? (res.json() as Promise<Entitlements>) : null))
      .then((value) => {
        if (live && value) setPlan(value);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const messageText = message?.text ?? null;
  useEffect(() => {
    if (messageText) messageRef.current?.focus();
  }, [messageText]);

  const allowed = plan?.import_structured_enabled ?? true;

  const choose = async (chosen: File | undefined) => {
    const client = activeSyncClient();
    if (!chosen || !client || paprikaRunning()) return;
    setProblem(null);
    dismissPaprikaRun();
    setPreview(null);
    const source = bufferedSource(chosen);
    setWorking("Opening the file…");
    try {
      // Fennl's copy up to date first, so a recipe imported before (here or on another device)
      // is matched and never imported twice (owner's choice 2026-12-01).
      await client.syncNow().catch(() => undefined);
      const existing = await client.importedRecipes(app);
      const read = await previewPaprika(
        source,
        chosen.name,
        existing,
        status.usage?.maxRecipeBytes ?? null,
        (done, total) => setWorking(`Reading recipe ${Math.min(done + 1, total)} of ${total}…`),
        app,
      );
      setFile({ source, name: chosen.name });
      setPreview(read);
      setUpdate(true);
      setTrash(new Map());
      if (embedded) await importAtOnce(read, source, chosen.name);
      else requestAnimationFrame(() => previewRef.current?.focus());
    } catch (error) {
      setProblem(
        error instanceof PaprikaFileError
          ? fileProblem(error.problem, app)
          : `Fennl couldn't read that file. Try exporting it from ${appName} again.`,
      );
    } finally {
      setWorking(null);
    }
  };

  const summary = preview ? planPaprika(preview, status.usage, status.photos) : null;
  const photosOn = status.photos?.enabled ?? false;
  const fillPhotos =
    preview && photosOn
      ? preview.items.filter(
          (item) =>
            item.missingPhotos.length > 0 &&
            (item.status === "unchanged" || (item.status === "changed" && !update)),
        )
      : [];
  const trashChoice = (item: PaprikaItem) => trash.get(item.uid) ?? "skip";
  const fromTrash = summary
    ? summary.inTrash.filter((item) => trashChoice(item) !== "skip").length
    : 0;
  const toDo = summary
    ? summary.add.length + (update ? summary.changed.length : 0) + fillPhotos.length + fromTrash
    : 0;
  const chooseAll = (choice: TrashChoice) =>
    setTrash(new Map((summary?.inTrash ?? []).map((item) => [item.uid, choice])));
  const allChoice = (choice: TrashChoice) =>
    summary !== null &&
    summary.inTrash.length > 0 &&
    summary.inTrash.every((item) => trashChoice(item) === choice);

  const importNow = () => {
    if (!file || !preview || !summary || !tree || running) return;
    setProblem(null);
    setPreview(null);
    setFile(null);
    void startPaprikaRun({
      source: file.source,
      fileName: file.name,
      app,
      plan: summary,
      choices: { updateChanged: update, trash },
      fillPhotos,
      items: preview.items,
      tree,
      photos: status.photos,
      needRoomLimit: summary.needRoomLimit,
    });
  };

  /**
   * Dropped on the Import page (U55 part 2, owner's choice 2026-12-08): imports as soon as it's
   * read, with no question: changed recipes updated, recipes in Trash left there.
   */
  const importAtOnce = async (read: PaprikaPreview, source: ByteSource, fileName: string) => {
    // The plan as it is now: reading the file synced first, which may have brought new Premium.
    const status = latestStatus.current;
    const photosOn = status.photos?.enabled ?? false;
    const categories = tree ?? (await loadCategoryTree());
    const planned = planPaprika(read, status.usage, status.photos);
    const lines = foundLines(read, planned, photosOn, status.usage?.maxRecipes ?? null);
    setPreview(null);
    setFile(null);
    const fill = photosOn
      ? read.items.filter((item) => item.missingPhotos.length > 0 && item.status === "unchanged")
      : [];
    const work = planned.add.length + planned.changed.length + fill.length;
    if (work === 0 || !categories) {
      setFound(
        categories
          ? [...lines, "Everything in this file is already in Fennl."]
          : ["Fennl couldn’t start the import just now. Choose the file again."],
      );
      return;
    }
    setFound(lines);
    void startPaprikaRun({
      source,
      fileName,
      app: read.app,
      plan: planned,
      choices: { updateChanged: true, trash: new Map() },
      fillPhotos: fill,
      items: read.items,
      tree: categories,
      photos: status.photos,
      needRoomLimit: planned.needRoomLimit,
    });
  };

  const photoUsage = status.usage?.photos;
  const photoRoom =
    photoUsage && photoUsage.maxBytes !== null
      ? Math.max(0, photoUsage.maxBytes - photoUsage.bytes)
      : null;

  useStartOnce(start, (files) => void choose(files[0]));

  return (
    <section
      className={`${styles.section} ${styles.sourceRow}`}
      aria-labelledby={embedded ? undefined : "import-paprika-title"}
    >
      {embedded ? (
        allowed ? null : (
          <p className={recipes.hint}>
            Importing from {appName} is part of Premium.{" "}
            <Link href="/settings/plan">See your plan</Link>.
          </p>
        )
      ) : (
        <SourceCard>
          <SourceIcon path={LAPTOP_ICONS.paprika} />
          <h2 id="import-paprika-title">From Paprika</h2>
          <p>
            Your whole Paprika library at once. In Paprika, choose <strong>File › Export</strong>,
            then <strong>All Recipes</strong>, and choose the <strong>.paprikarecipes</strong> file
            it saves. Fennl reads it on this device and shows what it found before anything is
            imported.
          </p>
          {allowed ? (
            <label
              className={`${recipes.primary} ${styles.sourceButton} ${working || running ? styles.off : ""}`}
              aria-disabled={working !== null || running}
            >
              <input
                type="file"
                className="visually-hidden"
                accept=".paprikarecipes,application/zip"
                disabled={working !== null || running}
                onChange={(event) => {
                  const chosen = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  void choose(chosen);
                }}
              />
              <UploadIcon />
              Choose the Paprika file
            </label>
          ) : (
            <p className={`${recipes.hint} ${styles.sourceAside}`}>
              Importing from Paprika is part of Premium.{" "}
              <Link href="/settings/plan">See your plan</Link>.
            </p>
          )}
        </SourceCard>
      )}
      {working ? (
        <p role="status" className={recipes.hint}>
          {working}
        </p>
      ) : null}
      {message ? (
        <p
          ref={messageRef}
          tabIndex={-1}
          role={message.problem ? "alert" : "status"}
          className={message.problem ? styles.problem : styles.note}
        >
          {message.text}
        </p>
      ) : null}

      {found ? (
        <ul className={`${styles.plainList} ${styles.rowNote}`}>
          {found.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}

      {preview && summary && !working && !embedded ? (
        <div className={`${styles.paprikaPreview} ${styles.subform}`}>
          <h3 ref={previewRef} tabIndex={-1} className={styles.smallTitle}>
            {preview.fileName}: {plural(preview.items.length + preview.problems.length, "recipe")}
          </h3>
          <ul className={styles.plainList}>
            {summary.add.length > 0 ? (
              <li>{plural(summary.add.length, "new recipe")} to import.</li>
            ) : null}
            {summary.needRoom.length > 0 ? (
              <li>
                {plural(summary.needRoom.length, "more recipe")} won&rsquo;t fit in your plan
                {status.usage?.maxRecipes !== null && status.usage?.maxRecipes !== undefined
                  ? ` (${status.usage.maxRecipes} recipes)`
                  : ""}
                . Premium has room for them; choose the file again once you have it.
              </li>
            ) : null}
            {summary.unchanged > 0 ? (
              <li>{plural(summary.unchanged, "recipe")} already in Fennl, unchanged.</li>
            ) : null}
            {photosOn ? (
              summary.photos > 0 ? (
                <li>
                  {plural(summary.photos, "photo")} (about {formatBytes(summary.photoBytes)}).
                  {photoRoom !== null && summary.photoBytes > photoRoom
                    ? ` Your photo storage has room for about ${formatBytes(photoRoom)}: photos are added until it's full, and the rest are listed so you can make room and choose the file again.`
                    : ""}
                </li>
              ) : null
            ) : (
              <li>
                Photos stay in Paprika: they&rsquo;re part of Premium. Every recipe&rsquo;s text
                comes in.
              </li>
            )}
          </ul>

          {summary.changed.length > 0 ? (
            <fieldset className={styles.paprikaChoice}>
              <legend>
                {plural(summary.changed.length, "recipe")} changed in Paprika since you imported{" "}
                {summary.changed.length === 1 ? "it" : "them"}
              </legend>
              <label className={styles.choose}>
                <input
                  type="radio"
                  name="paprika-changed"
                  checked={update}
                  onChange={() => setUpdate(true)}
                />
                Update {summary.changed.length === 1 ? "it" : "them"}. The version in Fennl now is
                kept: the recipe&rsquo;s page lets you compare and put it back.
              </label>
              <label className={styles.choose}>
                <input
                  type="radio"
                  name="paprika-changed"
                  checked={!update}
                  onChange={() => setUpdate(false)}
                />
                Leave {summary.changed.length === 1 ? "it" : "them"} as{" "}
                {summary.changed.length === 1 ? "it is" : "they are"}.
              </label>
            </fieldset>
          ) : null}

          {summary.inTrash.length > 0 ? (
            <fieldset className={styles.paprikaChoice}>
              <legend>
                {plural(summary.inTrash.length, "recipe")} from an earlier import{" "}
                {summary.inTrash.length === 1 ? "is" : "are"} in your Trash
              </legend>
              <div className={styles.trashAll} role="group" aria-label="For all of them">
                <button
                  type="button"
                  className={`${recipes.secondary} ${styles.plain}`}
                  aria-pressed={allChoice("restore")}
                  onClick={() => chooseAll("restore")}
                >
                  Bring all back
                </button>
                <button
                  type="button"
                  className={`${recipes.secondary} ${styles.plain}`}
                  aria-pressed={allChoice("fresh")}
                  onClick={() => chooseAll("fresh")}
                >
                  Import all afresh
                </button>
                <button
                  type="button"
                  className={`${recipes.secondary} ${styles.plain}`}
                  aria-pressed={allChoice("skip")}
                  onClick={() => chooseAll("skip")}
                >
                  Skip all
                </button>
              </div>
              <ul className={styles.trashList}>
                {summary.inTrash.map((item) => (
                  <li key={item.uid}>
                    <label>
                      <span>{item.title}</span>
                      <select
                        value={trashChoice(item)}
                        onChange={(event) =>
                          setTrash(
                            new Map(trash).set(item.uid, event.currentTarget.value as TrashChoice),
                          )
                        }
                      >
                        <option value="restore">Bring back from Trash</option>
                        <option value="fresh">Import a fresh copy</option>
                        <option value="skip">Skip</option>
                      </select>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ) : null}

          {preview.problems.length > 0 ? (
            <details>
              <summary>{plural(preview.problems.length, "recipe")} couldn&rsquo;t be read</summary>
              <ul className={styles.plainList}>
                {preview.problems.map((p, i) => (
                  <li key={`${p.name}-${i}`}>
                    {p.name}: {p.text}.
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {preview.others > 0 ? (
            <p className={recipes.hint}>
              {plural(preview.others, "other file")} in the export{" "}
              {preview.others === 1 ? "isn't a recipe" : "aren't recipes"} and{" "}
              {preview.others === 1 ? "was" : "were"} left out.
            </p>
          ) : null}

          <div className={styles.pasteRow}>
            {toDo > 0 ? (
              <button
                type="button"
                className={`${recipes.primary} ${styles.ink}`}
                onClick={importNow}
              >
                {summary.add.length > 0
                  ? `Import ${plural(summary.add.length, "recipe")}`
                  : "Import"}
              </button>
            ) : (
              <p className={styles.note}>Everything in this file is already in Fennl.</p>
            )}
            <button
              type="button"
              className={`${recipes.secondary} ${styles.plain}`}
              onClick={() => {
                setPreview(null);
                setFile(null);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
