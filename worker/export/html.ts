import type { DirectionStep, IngredientLine, NoteLink } from "../../shared/recipe";
import type { ExportPerson, ExportRecipe } from "../../shared/exportFormat";
import { noteLines } from "../../shared/noteLines";
import { servingsText, sourceLine, timeText } from "../../shared/recipeText";
import { isLinkOnly } from "../../shared/stepNumbers";
import { lineLinkIds } from "../../shared/wordLinks";

// The export's web pages (phase C10): one per recipe, and a contents page. Plain, self-contained
// HTML that opens in any browser and prints well, years from now, with no Fennl needed.

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Text as HTML, line breaks kept. */
const paragraphs = (text: string) =>
  text
    .split(/\n{2,}/)
    .filter((p) => p.trim())
    .map((p) => `<p>${escape(p.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("\n");

const STYLE = `
  body { font: 17px/1.55 Georgia, "Times New Roman", serif; color: #222; background: #fff;
    max-width: 44rem; margin: 2rem auto; padding: 0 1rem; }
  h1 { font-size: 2rem; line-height: 1.2; margin: 0.5rem 0; }
  h2 { font-size: 1.3rem; margin: 2rem 0 0.5rem; }
  h3 { font-size: 1.05rem; margin: 1.2rem 0 0.3rem; }
  .muted { color: #666; font-size: 0.95rem; }
  .facts { display: flex; flex-wrap: wrap; gap: 0.3rem 1.5rem; padding: 0; list-style: none; }
  ul.ingredients { padding-left: 1.2rem; }
  ol li, ul li { margin: 0.3rem 0; }
  ol li.gap, ul li.gap { margin-top: 1rem; }
  a { color: #24476b; }
  blockquote { margin: 0.8rem 0; padding-left: 1rem; border-left: 3px solid #ddd; }
  img { display: block; max-width: 100%; height: auto; margin: 1rem 0; border-radius: 6px; }
  @media print { a { color: inherit; text-decoration: none; } .noprint { display: none; } }
`;

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>${STYLE}</style>
</head>
<body>
${body}
</body>
</html>
`;
}

/** Another recipe in the export, by id: its title and its page, or undefined if it isn't in it. */
export type FindRecipe = (id: string) => { title: string; file: string } | undefined;

/** " (see Herb Butter)" after a linked line, the title opening its page; nothing if not here. */
function seeAlso(id: string | null | undefined, find: FindRecipe): string {
  const linked = id ? find(id) : undefined;
  if (!linked) return "";
  const href = linked.file.replace(/^recipes\//, "");
  return ` <span class="muted">(see <a href="${escape(href)}">${escape(linked.title)}</a>)</span>`;
}

/** "(see …)" for every recipe a line links to: the whole line's, then its words' (U49). */
function seeAll(line: Parameters<typeof lineLinkIds>[0], find: FindRecipe): string {
  return lineLinkIds(line)
    .map((id) => seeAlso(id, find))
    .join("");
}

/**
 * A note as HTML (U28): paragraphs at blank lines, a line ending in a colon bold, and a linked
 * line followed by the recipe it links to.
 */
function noteHtml(text: string, links: readonly NoteLink[] | null | undefined, find: FindRecipe) {
  const out: string[] = [];
  let paragraph: string[] = [];
  const close = () => {
    if (paragraph.length) out.push(`<p>${paragraph.join("<br>")}</p>`);
    paragraph = [];
  };
  for (const line of noteLines(text, links)) {
    if (line.blank) {
      close();
      continue;
    }
    const words = escape(line.text.trim());
    paragraph.push(line.heading ? `<strong>${words}</strong>` : words + seeAll(line, find));
  }
  close();
  return out.join("\n");
}

/**
 * Lines under their section headings; directions numbered across sections. A gap typed before a
 * line (U28) is a little space.
 */
function lines(
  items: (IngredientLine | DirectionStep)[],
  numbered: boolean,
  find: FindRecipe,
): string {
  const out: string[] = [];
  let open = false;
  let step = 0;
  const close = () => {
    if (open) out.push(numbered ? "</ol>" : "</ul>");
    open = false;
  };
  for (const line of items) {
    if (line.heading) {
      close();
      out.push(`<h3>${escape(line.text)}</h3>`);
      continue;
    }
    // A gap at the top of a list is space enough already.
    const gap = open && line.gapBefore;
    if (!open) {
      out.push(numbered ? `<ol start="${step + 1}">` : `<ul class="ingredients">`);
      open = true;
    }
    // A line that's only a link to a recipe has no number (U49).
    const unnumbered = numbered && isLinkOnly(line);
    if (!unnumbered) step += 1;
    const attrs = [
      gap ? ' class="gap"' : "",
      unnumbered ? ' style="list-style:none"' : numbered ? ` value="${step}"` : "",
    ].join("");
    out.push(`<li${attrs}>${escape(line.text)}${seeAll(line, find)}</li>`);
  }
  close();
  return out.join("\n");
}

const name = (people: Map<string, string>, userId: string) => people.get(userId) ?? "Someone";

/** "Oct 26, 2026". */
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** A photo, from a page in the recipes folder. Only photos that are in the .zip. */
function photo(p: { file: string | null; width: number; height: number }, alt: string): string {
  return p.file
    ? `<img src="../${escape(p.file)}" alt="${escape(alt)}" width="${p.width}" height="${p.height}" loading="lazy">`
    : "";
}

/** A recipe's own page; `find` names the recipes its lines link to. */
export function recipePage(
  recipe: ExportRecipe,
  people: ExportPerson[],
  find: FindRecipe = () => undefined,
): string {
  const names = new Map(people.map((p) => [p.userId, p.name]));
  const facts = [
    ["Prep", timeText(recipe.times.prep)],
    ["Cook", timeText(recipe.times.cook)],
    ["Total", timeText(recipe.times.total)],
    ["Makes", servingsText(recipe.servings)],
    ["Difficulty", recipe.difficultyText ?? recipe.difficulty],
  ].filter((f): f is [string, string] => Boolean(f[1]));
  const source = sourceLine(recipe.source);
  const photos = (recipe.photos ?? []).filter((p) => p.file);
  const gallery = photos.filter((p) => p.role === "photo");
  const cover = gallery[0];
  const parts = [
    `<p class="noprint"><a href="../index.html">← All recipes</a></p>`,
    recipe.source.kind === "person" && recipe.source.name
      ? `<p class="muted">${escape(recipe.source.name)}</p>`
      : "",
    `<h1>${escape(recipe.title)}</h1>`,
    // The cover (the first gallery photo); the rest at the end.
    cover ? photo(cover, recipe.title) : "",
    recipe.description.trim() ? paragraphs(recipe.description) : "",
    facts.length
      ? `<ul class="facts">${facts.map(([k, v]) => `<li><strong>${k}:</strong> ${escape(v)}</li>`).join("")}</ul>`
      : "",
    recipe.categories.length
      ? `<p class="muted">Categories: ${recipe.categories.map(escape).join(", ")}</p>`
      : "",
    recipe.ingredients.length
      ? `<h2>Ingredients</h2>\n${lines(recipe.ingredients, false, find)}`
      : "",
    recipe.directions.length ? `<h2>Directions</h2>\n${lines(recipe.directions, true, find)}` : "",
  ];

  // The recipe's own note, then the notes added in Fennl, each signed and dated (U7).
  const notes = (recipe.signedNotes ?? []).filter((n) => n.text.trim());
  if (recipe.notes.trim() || notes.length) {
    parts.push(
      `<h2>Notes</h2>`,
      recipe.notes.trim() ? noteHtml(recipe.notes, recipe.noteLinks, find) : "",
      ...notes.map(
        (n) =>
          `<blockquote>${noteHtml(n.text, n.links, find)}<p class="muted">— ${escape(name(names, n.userId))}, ${day(n.writtenAt)}</p></blockquote>`,
      ),
    );
  }
  const rated = recipe.opinions.filter((o) => o.rating !== null || o.favorite);
  if (rated.length) {
    parts.push(
      `<p class="muted">${rated
        .map(
          (o) =>
            `${escape(name(names, o.userId))}: ${o.rating !== null ? `${"★".repeat(o.rating)}` : ""}${
              o.favorite ? " (a favorite)" : ""
            }`,
        )
        .join(" · ")}</p>`,
    );
  }
  if (recipe.made.length) {
    const last = recipe.made[0];
    if (last) {
      parts.push(
        `<p class="muted">Made ${recipe.made.length} ${recipe.made.length === 1 ? "time" : "times"}; last on ${last.madeOn} by ${escape(name(names, last.userId))}.</p>`,
      );
    }
  }
  if (recipe.nutrition) {
    const values = Object.entries(recipe.nutrition.perServing);
    if (values.length || recipe.nutrition.text) {
      parts.push(
        `<h2>Nutrition per serving</h2>`,
        values.length
          ? `<ul class="facts">${values.map(([k, v]) => `<li><strong>${escape(k)}:</strong> ${v}</li>`).join("")}</ul>`
          : "",
        recipe.nutrition.text ? paragraphs(recipe.nutrition.text) : "",
      );
    }
  }
  if (source || recipe.source.url) {
    const label = escape(source ?? recipe.source.url ?? "");
    parts.push(
      `<p class="muted">Source: ${
        recipe.source.url ? `<a href="${escape(recipe.source.url)}">${label}</a>` : label
      }</p>`,
    );
  }
  const more = gallery.slice(1);
  const originals = photos.filter((p) => p.role === "import_original");
  if (more.length || originals.length) {
    parts.push(
      `<h2>Photos</h2>`,
      ...more.map((p, i) => photo(p, `${recipe.title}, photo ${i + 2}`)),
      ...originals.map((p, i) => photo(p, `${recipe.title}, original ${i + 1}`)),
    );
  }
  parts.push(`<p class="muted">Added by ${escape(name(names, recipe.ownerUserId))}.</p>`);
  return page(recipe.title, parts.filter(Boolean).join("\n"));
}

export interface ContentsEntry {
  title: string;
  file: string;
  categories: string[];
}

/** The contents page: every recipe, A to Z, with a word about the files. */
export function contentsPage(entries: ContentsEntry[], exportedAt: string): string {
  const sorted = [...entries].sort((a, b) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
  );
  const body = `
<h1>Your recipes</h1>
<p class="muted">Exported from Fennl on ${escape(exportedAt.slice(0, 10))}: ${entries.length} ${
    entries.length === 1 ? "recipe" : "recipes"
  }. Each one is a page you can open in any web browser. <code>fennl-recipes.json</code> has
the same recipes as data, for moving them to another app or back into Fennl.</p>
<ul>
${sorted
  .map(
    (e) =>
      `<li><a href="${escape(e.file)}">${escape(e.title)}</a>${
        e.categories.length
          ? ` <span class="muted">(${e.categories.map(escape).join(", ")})</span>`
          : ""
      }</li>`,
  )
  .join("\n")}
</ul>`;
  return page("Your recipes", body);
}

/** A file name for a recipe's page: its title, made safe, and part of its ID. */
export function recipeFile(recipe: { id: string; title: string }): string {
  const slug =
    recipe.title
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "recipe";
  return `recipes/${slug}-${recipe.id.slice(0, 8)}.html`;
}
