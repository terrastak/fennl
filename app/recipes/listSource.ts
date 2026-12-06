import type { RecipeSummary } from "../sync/dbProtocol";

// The recipe list's Source column (U43 part 3): its words, and its link when it has a safe one.

/** A web address safe to link to (http or https), or null. */
export function linkable(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** The source's name, or its site when only the address is known. */
export function sourceText(recipe: RecipeSummary): string | null {
  const name = recipe.sourceName?.trim();
  if (name) return name;
  const url = linkable(recipe.sourceUrl);
  return url ? new URL(url).hostname.replace(/^www\./, "") : null;
}
