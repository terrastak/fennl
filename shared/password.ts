/** Changing an account's password (U72). Shared by the Worker and the app. */

/** The shortest and longest password Fennl takes. */
export const PASSWORD_LENGTH = { min: 8, max: 128 } as const;

/** What Settings › Account shows (GET /api/account/password). */
export interface PasswordStatus {
  /** When the password was last changed, or first set; null for an account without one. */
  changedAt: string | null;
  /** The other ways this account signs in ("google", "apple"). */
  others: string[];
}

/** Why a change was refused: Fennl's own answers, and Better Auth's in capitals. */
export type PasswordProblem =
  | "unauthorized"
  | "not_while_impersonating"
  | "invalid"
  | "INVALID_PASSWORD"
  | "SAME_PASSWORD"
  | "PASSWORD_TOO_SHORT"
  | "PASSWORD_TOO_LONG"
  | "TOO_MANY_WRONG_PASSWORDS"
  | "CREDENTIAL_ACCOUNT_NOT_FOUND"
  | "FAILED";
