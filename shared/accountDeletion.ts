// Deleting an account (H2 part 2, owner's choices 2026-12-09): shared by the server and the app.

export const ACCOUNT_DELETION = {
  /** Days an account waits after "Delete account"; signing in before then cancels it. */
  days: 7,
  /**
   * An account that signs in only with Google or Apple confirms by signing in again: its sign-in
   * must be this recent.
   */
  freshSignInMinutes: 10,
} as const;

/** POST /api/account/delete: why it was refused. */
export type DeletionRefusal =
  "family_starter" | "wrong_password" | "sign_in_again" | "not_while_impersonating";

/** POST /api/account/delete: when it will be deleted. */
export interface DeletionScheduled {
  deleteAfter: string;
}
