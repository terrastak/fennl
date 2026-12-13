// The name the small window shows while it imports (U61): the recipe's own name from the page's
// recipe data when it has some, else the page's title without the site's name after it
// ("Classic Lemon Bars | Sally's Baking Addiction" → "Classic Lemon Bars").

const ENTITIES: Record<string, string> = {
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  ndash: "–",
  mdash: "—",
};

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n =
        code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

function isRecipe(type: unknown): boolean {
  return Array.isArray(type) ? type.includes("Recipe") : type === "Recipe";
}

/** The first Recipe's name in a piece of recipe data (@graph and lists included). */
function nameIn(data: unknown, depth = 0): string | null {
  if (depth > 4 || data === null || typeof data !== "object") return null;
  if (Array.isArray(data)) {
    for (const item of data) {
      const found = nameIn(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const node = data as Record<string, unknown>;
  if (isRecipe(node["@type"]) && typeof node.name === "string") return node.name;
  return nameIn(node["@graph"], depth + 1);
}

function fromData(html: string): string | null {
  const blocks = html.matchAll(
    /<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const [, json] of blocks) {
    try {
      const found = nameIn(JSON.parse(json ?? ""));
      if (found) return found;
    } catch {
      // Not readable: the next one, or the title.
    }
  }
  return null;
}

function fromTitle(html: string): string | null {
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1];
  if (!title) return null;
  return title.split(/\s+[|–—-]\s+/)[0] ?? null;
}

/** The recipe's name, or null when the page has none worth showing. */
export function recipeName(html: string): string | null {
  const raw = fromData(html) ?? fromTitle(html);
  if (!raw) return null;
  const name = decode(raw).replace(/\s+/g, " ").trim();
  if (name.length < 3) return null;
  return name.length > 90 ? `${name.slice(0, 89).trimEnd()}…` : name;
}
