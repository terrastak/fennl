import { useEffect, useRef, useState } from "react";
import { useStartOnce } from "../import/startOnce";
import { IMPORT_RULES, type ImportJobSummary } from "../../shared/importJobs";
import type { AiImportUsage } from "../../shared/limits";
import { groupPhotoPages, importPhotoPages, photoProblemText } from "../import/api";
import { eachOwnRecipe, oneRecipe, PHOTO_GROUP_RULES } from "../../shared/photoGroups";
import { AI_PAUSED_TEXT, aiResetText } from "../limits/limitText";
import { photoEncoder, problemText, UploadProblem, uploadPrepared } from "../photos/addPhotos";
import { preparePhoto } from "../photos/prepare";
import { currentPhotoCache } from "../photos/usePhoto";
import recipes from "../recipes/recipes.module.css";
import { activeSyncClient, useSyncStatus } from "../sync/useSync";
import { cameraAvailable } from "./camera";
import { CameraView } from "./CameraView";
import { CropDialog } from "./CropDialog";
import {
  allScreenshots,
  cropOnOriginal,
  isScreenshot,
  moved,
  turned,
  type ScanPage,
} from "./pages";
import { editedPreview, smallCopy } from "./preview";
import { looksBlurry } from "./sharpness";
import styles from "./scan.module.css";
import importStyles from "../import/import.module.css";
import { SourceCard, SourceIcon, UploadIcon } from "../import/SourceRow";
import { LaptopIcon } from "../recipes/LaptopIcon";
import { LAPTOP_ICONS } from "../recipes/laptopIcons";

// Importing a recipe from photos (phase E9; spec.md E9): photograph the pages with the live
// camera (page after page, then Done), the phone's own camera, or choose photos; put them in
// order, turn, crop or remove them; then Fennl prepares each page on this device (at most
// 3000 px, WebP about 90: spec.md D2), uploads it to the person's photos (counted like any photo)
// and the AI reads them into a draft for review. On phones and tablets (judged by touch) there's
// the live camera and the phone's own camera as well as choosing photos; computers choose photos.
// E11: screenshots are chosen the same way; when every page is one, the AI reads them as
// screenshots of a post, message or email (isScreenshot, app/scan/pages.ts).

const PICKABLE = "image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif";

function touchDevice(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
}

const editKey = (page: ScanPage) => `${page.turns}:${JSON.stringify(page.crop)}`;

export function PhotoImport({
  onImported,
  start,
  scan = false,
}: {
  onImported(jobs: ImportJobSummary[]): void;
  /** The photos, already chosen on the Import page (U55): no card of its own, it starts on them. */
  start?: File[];
  /** Opened by a phone's Scan pages on the Import page: the camera at once. */
  scan?: boolean;
}) {
  const embedded = start !== undefined || scan;
  const status = useSyncStatus();
  const [ai, setAi] = useState<AiImportUsage | null>(null);
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const made = useRef(new Map<string, { key: string; url: string }>());
  // Opened by a phone's Scan pages (U55): the camera at once.
  const [camera, setCamera] = useState(() => scan && cameraAvailable());
  const [cropping, setCropping] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Fennl's guess at how photos dropped together make recipes, when it isn't sure (U55 part 2).
  // Its guess is kept by page, so turning, cropping, moving or removing pages meanwhile counts.
  const [question, setQuestion] = useState<{ guess: string[][]; chosen: number } | null>(null);
  const [announce, setAnnounce] = useState("");
  const [touch] = useState(touchDevice);
  const [online, setOnline] = useState(() => navigator.onLine);
  const problemRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let live = true;
    void fetch("/api/ai/usage")
      .then((res) => (res.ok ? (res.json() as Promise<AiImportUsage>) : null))
      .then((usage) => {
        if (live && usage) setAi(usage);
      })
      .catch(() => undefined);
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      live = false;
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  useEffect(() => {
    if (problem) problemRef.current?.focus();
  }, [problem]);

  // Each page's preview, turned and cropped as arranged, redrawn only when that changes.
  useEffect(() => {
    let live = true;
    const ids = new Set(pages.map((p) => p.id));
    for (const [id, preview] of made.current) {
      if (!ids.has(id)) {
        URL.revokeObjectURL(preview.url);
        made.current.delete(id);
      }
    }
    void Promise.all(
      pages.map(async (page) => {
        const key = editKey(page);
        const had = made.current.get(page.id);
        if (had?.key === key) return;
        const url = await editedPreview(page.small, page).catch(() => null);
        if (!url) return;
        if (!live) {
          URL.revokeObjectURL(url);
          return;
        }
        if (had) URL.revokeObjectURL(had.url);
        made.current.set(page.id, { key, url });
      }),
    ).then(() => {
      if (live) {
        setPreviews(Object.fromEntries([...made.current].map(([id, p]) => [id, p.url])));
      }
    });
    return () => {
      live = false;
    };
  }, [pages]);

  useEffect(
    () => () => {
      for (const preview of made.current.values()) URL.revokeObjectURL(preview.url);
    },
    [],
  );

  const premiumPhotos = status.photos?.enabled ?? true;
  const notIncluded = ai ? !ai.enabled : !premiumPhotos;
  const unavailable = notIncluded
    ? "Reading recipes from photos is part of Premium."
    : ai?.paused
      ? AI_PAUSED_TEXT
      : ai?.usedUp
        ? aiResetText(ai)
        : null;
  // Photos dropped on the Import page may be several recipes (U55 part 2): up to the grouping's
  // number; one recipe chosen or photographed here, up to a photo import's pages.
  const maxPages = start !== undefined ? PHOTO_GROUP_RULES.photos : IMPORT_RULES.photoPages;
  const room = maxPages - pages.length;
  const canAdd = !unavailable && working === null && room > 0;

  /**
   * Adds pictures as pages (as many as there's room for). `taken`: by the camera, just now.
   * Returns the pages added.
   */
  const addPictures = async (files: Blob[], taken: boolean): Promise<ScanPage[]> => {
    setProblem(null);
    const wanted = files.slice(0, Math.max(0, room));
    const added: ScanPage[] = [];
    let unusable = 0;
    for (const file of wanted) {
      try {
        const { small, sharpness } = await smallCopy(file);
        added.push({
          id: crypto.randomUUID(),
          file,
          small,
          sharpness,
          screenshot: isScreenshot(file, taken),
          turns: 0,
          crop: null,
        });
      } catch {
        unusable += 1;
      }
    }
    setPages((current) => [...current, ...added].slice(0, maxPages));
    if (unusable > 0) {
      setProblem(
        unusable === 1
          ? "One file isn't a photo Fennl can use. Try a JPEG, PNG, WebP or GIF."
          : `${unusable} files aren't photos Fennl can use. Try JPEG, PNG, WebP or GIF.`,
      );
    } else if (files.length > wanted.length) {
      setProblem(
        start !== undefined
          ? `Fennl takes up to ${maxPages} photos at once; the rest were left out.`
          : `Up to ${IMPORT_RULES.photoPages} photos make one recipe; the rest were left out.`,
      );
    }
    return added;
  };

  const choose = (input: HTMLInputElement, taken: boolean) => {
    const files = input.files ? [...input.files] : [];
    input.value = "";
    void addPictures(files, taken).then((added) => {
      if (added.length > 0) {
        setAnnounce(added.length === 1 ? "Photo added." : `${added.length} photos added.`);
      }
    });
  };

  const update = (id: string, change: (page: ScanPage) => ScanPage) =>
    setPages((current) => current.map((p) => (p.id === id ? change(p) : p)));

  const remove = (index: number) => {
    if (pages.length === 1) setQuestion(null);
    setPages((current) => current.filter((_, i) => i !== index));
    setAnnounce(`Page ${index + 1} removed.`);
  };

  const move = (index: number, to: number) => {
    setPages((current) => moved(current, index, to));
    setAnnounce(`Page ${index + 1} is now page ${to + 1}.`);
  };

  /** Each page prepared on this device and uploaded; their hashes, or null (the problem said). */
  const upload = async (list: ScanPage[], label: string): Promise<string[] | null> => {
    const cache = currentPhotoCache();
    const me = activeSyncClient()?.userId;
    if (!cache || !me) return null;
    const hashes: string[] = [];
    try {
      for (const [i, page] of list.entries()) {
        const of = `${i + 1} of ${list.length}`;
        setWorking(
          list.length === 1
            ? `Getting the photo ready${label}…`
            : `Getting page ${of} ready${label}…`,
        );
        const prepared = await preparePhoto(
          page.file,
          "page",
          photoEncoder(),
          status.photos?.maxFileBytes ?? null,
          { turns: page.turns, crop: cropOnOriginal(page) },
        ).catch(() => {
          throw new UploadProblem("not_a_photo");
        });
        setWorking(
          list.length === 1 ? `Uploading the photo${label}…` : `Uploading page ${of}${label}…`,
        );
        hashes.push(await uploadPrepared(prepared, me, cache));
      }
    } catch (error) {
      setWorking(null);
      setProblem(
        error instanceof UploadProblem
          ? problemText(error.problem, null)
          : "The photos couldn't be uploaded. Please try again.",
      );
      return null;
    }
    return hashes;
  };

  /**
   * Reads each group of pages as one recipe, in turn (each one AI import), stopping cleanly when
   * the month's AI imports run out.
   */
  const readGroups = async (groups: ScanPage[][]) => {
    if (groups.length === 0) return;
    setProblem(null);
    setQuestion(null);
    const jobs: ImportJobSummary[] = [];
    let stopped: string | null = null;
    for (const [i, group] of groups.entries()) {
      const label = groups.length === 1 ? "" : ` (recipe ${i + 1} of ${groups.length})`;
      const hashes = await upload(group, label);
      if (!hashes) return;
      setWorking(
        groups.length === 1
          ? "Reading the recipe… This can take up to a minute."
          : `Reading recipe ${i + 1} of ${groups.length}…`,
      );
      const result = await importPhotoPages(hashes, allScreenshots(group));
      if ("problem" in result) {
        stopped = photoProblemText(result.problem);
        break;
      }
      jobs.push(...result.jobs);
    }
    setWorking(null);
    if (stopped) {
      setProblem(
        jobs.length > 0
          ? `${stopped} The ${jobs.length === 1 ? "recipe" : `${jobs.length} recipes`} read so far ${jobs.length === 1 ? "is" : "are"} waiting for review.`
          : stopped,
      );
    }
    if (jobs.length > 0) {
      setPages([]);
      onImported(jobs);
    }
  };

  const read = () => readGroups([pages]);

  /**
   * Photos dropped on the Import page (U55 part 2, owner's choice 2026-12-08): one is read at
   * once; several are looked at first (free) to see which belong to the same recipe, then read
   * at once when Fennl is sure, or its guess is shown, already picked, to read or change.
   */
  const readDropped = async (added: ScanPage[]) => {
    if (added.length === 1) return readGroups([added]);
    setWorking("Looking at the photos…");
    const answer = await groupPhotoPages(added.map((page) => page.small));
    setWorking(null);
    if ("problem" in answer) {
      if (answer.problem === "monthly_limit" || answer.problem === "paused") {
        setProblem(photoProblemText(answer.problem));
        return;
      }
      // Couldn't look: Fennl asks, guessing one recipe when that fits.
      setQuestion({ guess: idsOf(guessWithout(added.length), added), chosen: 0 });
      return;
    }
    if (answer.sure) return readGroups(pagesOf(answer.groups, added));
    setQuestion({ guess: idsOf(answer.groups, added), chosen: 0 });
  };

  const croppingPage = pages.find((p) => p.id === cropping);

  // In a row on the Import page (U55): more pages for the same recipe.
  const addMore = (
    <label className={`${recipes.secondary} ${importStyles.quiet} ${canAdd ? "" : styles.off}`}>
      <input
        type="file"
        className="visually-hidden"
        accept={PICKABLE}
        multiple
        disabled={!canAdd}
        onChange={(event) => choose(event.currentTarget, false)}
      />
      <UploadIcon />
      Add photos
    </label>
  );

  useStartOnce(start, (files) => {
    if (notIncluded) return;
    void addPictures(files, false).then((added) => {
      if (added.length > 0) void readDropped(added);
    });
  });

  return (
    <section
      className={`${styles.section} ${importStyles.sourceRow}`}
      aria-labelledby={embedded ? undefined : "import-photos-title"}
    >
      {embedded ? (
        unavailable ? (
          <p className={recipes.hint}>{unavailable}</p>
        ) : !online ? (
          <p className={recipes.hint}>Importing photos needs a connection.</p>
        ) : pages.length === 0 && !camera && working === null ? (
          addMore
        ) : null
      ) : (
        <SourceCard>
          <SourceIcon path={LAPTOP_ICONS.import} />
          <h2 id="import-photos-title">From photos or screenshots</h2>
          <p>
            A handwritten card, a cookbook page or a printout: take a photo of each side or page. Or
            a recipe in a post, message or email: choose its screenshots. Put them in order, and
            Fennl reads them into a recipe for you to check. They&rsquo;re kept with the recipe.
          </p>

          {unavailable ? (
            <p className={`${recipes.hint} ${importStyles.sourceAside}`}>{unavailable}</p>
          ) : !online ? (
            <p className={`${recipes.hint} ${importStyles.sourceAside}`}>
              Importing photos needs a connection.
            </p>
          ) : (
            <div className={`${styles.addButtons} ${importStyles.sourceControl}`}>
              {touch && cameraAvailable() ? (
                <button
                  type="button"
                  className={`${recipes.primary} ${importStyles.sourceButton}`}
                  disabled={!canAdd}
                  onClick={() => {
                    setProblem(null);
                    setCamera(true);
                  }}
                >
                  <LaptopIcon path={LAPTOP_ICONS.import} />
                  Scan pages
                </button>
              ) : null}
              {touch ? (
                <label
                  className={`${recipes.secondary} ${importStyles.sourceButton} ${canAdd ? "" : styles.off}`}
                >
                  <input
                    type="file"
                    className="visually-hidden"
                    accept="image/*"
                    capture="environment"
                    disabled={!canAdd}
                    onChange={(event) => choose(event.currentTarget, true)}
                  />
                  <LaptopIcon path={LAPTOP_ICONS.import} />
                  Take photo
                </label>
              ) : null}
              <label
                className={`${touch ? recipes.secondary : recipes.primary} ${importStyles.sourceButton} ${canAdd ? "" : styles.off}`}
              >
                <input
                  type="file"
                  className="visually-hidden"
                  accept={PICKABLE}
                  multiple
                  disabled={!canAdd}
                  onChange={(event) => choose(event.currentTarget, false)}
                />
                <UploadIcon />
                Choose photos
              </label>
            </div>
          )}
        </SourceCard>
      )}

      {pages.length > 0 ? (
        // One white box the grid's width on a laptop (U24); adds nothing elsewhere.
        <div className={importStyles.opened}>
          <h3 className={styles.pagesTitle} id="pages-title">
            {pages.length === 1 ? "1 page" : `${pages.length} pages`}, read in this order
          </h3>
          <ol className={styles.pages} aria-labelledby="pages-title">
            {pages.map((page, i) => {
              const n = i + 1;
              return (
                <li key={page.id} className={styles.page}>
                  <div className={styles.pagePicture}>
                    {previews[page.id] ? <img src={previews[page.id]} alt={`Page ${n}`} /> : null}
                  </div>
                  <div className={styles.pageText}>
                    <p className={styles.pageName}>Page {n}</p>
                    {looksBlurry(page.sharpness) ? (
                      <p className={styles.blurNote}>Looks blurry. A clearer photo reads better.</p>
                    ) : null}
                    <div className={styles.pageTools}>
                      <button
                        type="button"
                        className={styles.tool}
                        aria-label={`Move page ${n} up`}
                        disabled={i === 0 || working !== null}
                        onClick={() => move(i, i - 1)}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        className={styles.tool}
                        aria-label={`Move page ${n} down`}
                        disabled={i === pages.length - 1 || working !== null}
                        onClick={() => move(i, i + 1)}
                      >
                        Down
                      </button>
                      <button
                        type="button"
                        className={styles.tool}
                        aria-label={`Turn page ${n}`}
                        disabled={working !== null}
                        onClick={() => {
                          update(page.id, turned);
                          setAnnounce(`Page ${n} turned.`);
                        }}
                      >
                        Turn
                      </button>
                      <button
                        type="button"
                        className={styles.tool}
                        aria-label={`Crop page ${n}`}
                        disabled={working !== null}
                        onClick={() => setCropping(page.id)}
                      >
                        Crop
                      </button>
                      <button
                        type="button"
                        className={styles.tool}
                        aria-label={`Remove page ${n}`}
                        disabled={working !== null}
                        onClick={() => remove(i)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          {question ? (
            <GroupQuestion
              pages={pages}
              question={question}
              working={working !== null}
              onChoose={(chosen) => setQuestion({ ...question, chosen })}
              onRead={(groups) => void readGroups(groups)}
            />
          ) : null}
          {question ? null : room === 0 ? (
            <p className={recipes.hint}>
              That&rsquo;s {IMPORT_RULES.photoPages} photos, as many as one recipe takes.
            </p>
          ) : null}
          {question || (start !== undefined && working !== null) ? null : (
            <div className={styles.addButtons}>
              <button
                type="button"
                className={`${recipes.primary} ${importStyles.ink}`}
                disabled={
                  working !== null ||
                  !online ||
                  Boolean(unavailable) ||
                  pages.length > IMPORT_RULES.photoPages
                }
                onClick={() => void read()}
              >
                Read the recipe
              </button>
              {embedded ? addMore : null}
              <button
                type="button"
                className={`${recipes.secondary} ${importStyles.quiet}`}
                disabled={working !== null}
                onClick={() => {
                  setPages([]);
                  setProblem(null);
                  setAnnounce("Pages cleared.");
                }}
              >
                <LaptopIcon path={LAPTOP_ICONS.again} />
                Start over
              </button>
            </div>
          )}
          {question ? null : (
            <p className={recipes.hint}>
              Reading counts as one of this month&rsquo;s AI imports. The photos are stored in your
              account with the recipe.
            </p>
          )}
        </div>
      ) : null}

      {working ? (
        <p role="status" className={recipes.hint}>
          {working}
        </p>
      ) : null}
      {problem ? (
        <p ref={problemRef} tabIndex={-1} role="alert" className={styles.problem}>
          {problem}
        </p>
      ) : null}
      <p role="status" className="visually-hidden">
        {announce}
      </p>

      {camera ? (
        <CameraView
          count={pages.length}
          max={IMPORT_RULES.photoPages}
          onTaken={async (picture) => {
            const [page] = await addPictures([picture], true);
            return page ? { id: page.id, sharpness: page.sharpness } : null;
          }}
          onRetake={(id) => setPages((current) => current.filter((p) => p.id !== id))}
          onDone={() => setCamera(false)}
          onFailed={(reason) => {
            setCamera(false);
            setProblem(
              reason === "NotAllowedError"
                ? "Fennl wasn't allowed to use the camera. You can allow it in your browser's settings, or use “Take photo” for your phone's own camera."
                : "The camera didn't start. Use “Take photo” for your phone's own camera instead.",
            );
          }}
        />
      ) : null}
      {croppingPage ? (
        <CropDialog
          small={croppingPage.small}
          edit={croppingPage}
          pageNumber={pages.indexOf(croppingPage) + 1}
          onCancel={() => setCropping(null)}
          onDone={(crop) => {
            update(croppingPage.id, (p) => ({ ...p, crop }));
            setCropping(null);
            setAnnounce(
              crop ? `Page ${pages.indexOf(croppingPage) + 1} cropped.` : "Showing the whole page.",
            );
          }}
        />
      ) : null}
    </section>
  );
}

/** Without Fennl's look: one recipe when that fits, else each photo its own. */
function guessWithout(count: number): number[][] {
  return count <= IMPORT_RULES.photoPages ? oneRecipe(count) : eachOwnRecipe(count);
}

/** "photo 3", "photos 1 and 2", "photos 1–4", "photos 1, 3 and 5". */
function photosText(group: number[]): string {
  const n = group.map((i) => i + 1);
  if (n.length === 1) return `photo ${n[0]}`;
  const run = n.every((x, i) => i === 0 || x === (n[i - 1] ?? 0) + 1);
  if (run && n.length > 2) return `photos ${n[0]}–${n[n.length - 1]}`;
  return `photos ${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

/**
 * Fennl's guess at how photos make recipes, already picked, with the other ways (owner's choice
 * 2026-12-08: a tap changes it), then Read. The pages as they are now: turned, cropped, moved or
 * removed since.
 */
function GroupQuestion({
  pages,
  question,
  working,
  onChoose,
  onRead,
}: {
  pages: ScanPage[];
  question: { guess: string[][]; chosen: number };
  working: boolean;
  onChoose(chosen: number): void;
  onRead(groups: ScanPage[][]): void;
}) {
  const count = pages.length;
  const place = new Map(pages.map((page, i) => [page.id, i]));
  // The guess by the pages' places now, pages removed left out.
  const guess = question.guess
    .map((ids) =>
      ids
        .map((id) => place.get(id))
        .filter((i): i is number => i !== undefined)
        .sort((x, y) => x - y),
    )
    .filter((g) => g.length > 0)
    .sort((x, y) => (x[0] ?? 0) - (y[0] ?? 0));
  const options: { groups: number[][]; label: string }[] = [];
  const add = (groups: number[][], label: string) => {
    if (!options.some((o) => JSON.stringify(o.groups) === JSON.stringify(groups))) {
      options.push({ groups, label });
    }
  };
  add(
    guess,
    guess.length === 1
      ? "As one recipe"
      : `As ${guess.length} recipes: ${guess.map(photosText).join(", then ")}`,
  );
  if (count <= IMPORT_RULES.photoPages) add(oneRecipe(count), "As one recipe");
  add(eachOwnRecipe(count), "Each photo as its own recipe");
  const chosen = options[question.chosen] ?? options[0];
  return (
    <fieldset className={styles.groupQuestion}>
      <legend>How should Fennl read these {count} photos?</legend>
      {options.map((option, i) => (
        <label key={option.label} className={styles.groupChoice}>
          <input
            type="radio"
            name="photo-groups"
            checked={option === chosen}
            disabled={working}
            onChange={() => onChoose(i)}
          />
          {option.label}
        </label>
      ))}
      <p className={recipes.hint}>
        Each recipe read counts as one of this month&rsquo;s AI imports.
      </p>
      <div className={styles.addButtons}>
        <button
          type="button"
          className={`${recipes.primary} ${importStyles.ink}`}
          disabled={working || !chosen || count === 0}
          onClick={() => chosen && onRead(pagesOf(chosen.groups, pages))}
        >
          {chosen && chosen.groups.length > 1
            ? `Read ${chosen.groups.length} recipes`
            : "Read the recipe"}
        </button>
      </div>
    </fieldset>
  );
}

/** Groups of places as the pages' ids. */
function idsOf(groups: number[][], pages: ScanPage[]): string[][] {
  return groups.map((g) => g.flatMap((i) => (pages[i] ? [pages[i].id] : [])));
}

/** The pages of each group, by their places. */
function pagesOf(groups: number[][], pages: ScanPage[]): ScanPage[][] {
  return groups.map((g) => g.flatMap((i) => (pages[i] ? [pages[i]] : [])));
}
