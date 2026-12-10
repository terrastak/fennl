// Just after "Delete account" (H2 part 2): the sign-in page says when the account will be
// deleted, and how to keep it. Kept for this tab only; signing in forgets it.

const KEY = "fennl:deleting";

export function rememberDeletion(deleteAfter: string): void {
  try {
    sessionStorage.setItem(KEY, deleteAfter);
  } catch {
    // Storage refused: the email says the same.
  }
}

export function forgetDeletion(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing kept.
  }
}

/** "Your account will be deleted on December 17, 2026. Sign in before then to keep it." */
export function deletionNotice(): string | null {
  let when: string | null;
  try {
    when = sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
  if (!when) return null;
  const date = new Date(when);
  if (Number.isNaN(date.getTime())) return null;
  const day = date.toLocaleDateString("en-US", { dateStyle: "long" });
  return `Your account will be deleted on ${day}. Sign in before then to keep it.`;
}
