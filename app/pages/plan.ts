import type { Entitlements } from "../../shared/entitlements";

/** "3 MB", "2 GB", "256 KB": sizes as people say them (1 MB = 1024 KB). */
export function formatBytes(bytes: number): string {
  const units = [
    { size: 1024 ** 3, name: "GB" },
    { size: 1024 ** 2, name: "MB" },
    { size: 1024, name: "KB" },
  ];
  for (const unit of units) {
    if (bytes >= unit.size) {
      const value = bytes / unit.size;
      return `${Number.isInteger(value) ? value : value.toFixed(1)} ${unit.name}`;
    }
  }
  return `${bytes} bytes`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** The plan's name, as shown in Settings › Plan and usage. The household tier is called Family
 * wherever people see it (U37). */
export function planName(e: Entitlements): string {
  if (e.tier === "free") return "Free";
  const kind = e.tier === "household" ? "Family" : "Individual";
  if (e.trialing) return `Premium ${kind} (trial)`;
  return `Premium ${kind}`;
}

/** A sentence about the plan's state, when there's something to say. */
export function planStatus(e: Entitlements): string | null {
  if (e.past_due)
    return "Your last payment didn't go through. We'll try again; nothing changes meanwhile.";
  if (e.source === "promo_code" && !e.ends_at) return "Included with your code, with no end date.";
  if (e.ends_at && e.source === "promo_code")
    return `Included with your code until ${formatDate(e.ends_at)}. After that you're on Free: your recipes stay, and photos are kept for 90 days.`;
  if (e.ends_at)
    return `Premium until ${formatDate(e.ends_at)}, then Free: your recipes stay, and photos are kept for 90 days.`;
  return null;
}

/** The account's household, as /api/household answers it. */
export interface FamilySummary {
  name: string;
  members: { name: string; isYou: boolean }[];
}

/**
 * The Family's line under Plan and usage (U37): its name and who's in it, "June's kitchen · Just
 * you" or "June's kitchen · You and Sam".
 */
export function familyLine(family: FamilySummary): string {
  const names = ["You", ...family.members.filter((m) => !m.isYou).map((m) => m.name)];
  const who =
    names.length === 1 ? "Just you" : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return family.name ? `${family.name} · ${who}` : who;
}
