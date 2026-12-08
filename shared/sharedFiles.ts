import type { UnreadableReason } from "./importKinds";

// Files people send Fennl because it can't read them (U55 part 1, owner's choices 2026-12-08),
// so Fennl's team can add their kind. Shared by the app, the Worker and the admin console.

/** Sanity caps, not plan limits: the same on every plan. */
export const SHARED_FILE_RULES = {
  /** Files a person may send in a day. */
  perDay: 10,
  /** Largest file. */
  maxBytes: 50 * 1024 * 1024,
  nameChars: 200,
  appChars: 80,
} as const;

/** Why Fennl couldn't read it: as the Import page recognised it. */
export type SharedFileReason = UnreadableReason;

const REASONS: readonly SharedFileReason[] = ["doc", "pages", "odt", "empty", "unknown"];

export function isSharedFileReason(value: string): value is SharedFileReason {
  return (REASONS as readonly string[]).includes(value);
}

/** One shared file as the admin console lists it. */
export interface SharedFileView {
  id: string;
  fileName: string;
  contentType: string | null;
  bytes: number;
  reason: SharedFileReason;
  appName: string | null;
  createdAt: number;
  /** When an admin marked its kind added to Fennl (and the person was emailed), else null. */
  addedAt: number | null;
  userId: string;
  /** The person's address and name, while the account exists. */
  email: string | null;
  name: string | null;
}

/** What Fennl took each kind for, in the console's words. */
export const SHARED_FILE_REASON_WORDS: Record<SharedFileReason, string> = {
  doc: "Older Word file",
  pages: "Apple Pages",
  odt: "LibreOffice file",
  empty: "Empty file",
  unknown: "Not recognised",
};
