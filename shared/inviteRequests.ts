/**
 * Ask for an invite (U57): the front page's Join the beta keeps the address of someone without a
 * code, once they've used the link in "Confirm your address", and the admin console's Join the
 * beta sends them invites. Dates are ISO strings.
 */

/** Where one request stands, worked out from its row and whether an account uses the address. */
export type InviteRequestStatus =
  /** The confirm email went; its link not used yet. Never offered an invite. */
  | "unconfirmed"
  /** Confirmed, waiting for an invite. */
  | "waiting"
  /** Sent an invite from the console, or marked invited by hand. */
  | "invited"
  /** An account uses the address now. */
  | "joined";

export interface AdminInviteRequest {
  id: string;
  email: string;
  createdAt: string;
  /** When its confirm link was used, or null. */
  confirmedAt: string | null;
  /** When it was sent an invite or marked invited, or null. */
  invitedAt: string | null;
  /** The code sent in the invite email (its code, such as "HARBOR-2027"), or null. */
  inviteCode: string | null;
  status: InviteRequestStatus;
}

/** What the admin console's Join the beta shows. */
export interface AdminInviteRequests {
  /** Whether Join the beta takes new requests (the `invite_requests_open` setting). */
  open: boolean;
  requests: AdminInviteRequest[];
}

/** A code the console can send in invites: it allows sign-up, works now and has room. */
export interface InviteCodeChoice {
  id: string;
  code: string;
  label: string;
  /** Uses left, or null for no limit. */
  left: number | null;
}

/** Most invites sent at once from the console (D1 takes 100 values a statement). */
export const MAX_INVITES_AT_ONCE = 50;

/** What sending invites did: how many went, and the ids of any that didn't. */
export interface SendInvitesResult {
  sent: number;
  failed: string[];
}

/**
 * How the front page's Ask for an invite came out, the page's words for each:
 * `check` (the same whether or not an email went, so the page never tells anyone who asked),
 * `invalid`, `busy` (too many tries), `robot` (Cloudflare's check didn't pass), `closed`.
 */
export type AskResult = "check" | "invalid" | "busy" | "robot" | "closed";

export const ASK_RESULTS: readonly AskResult[] = ["check", "invalid", "busy", "robot", "closed"];

/** How the confirm link's button came out. */
export type ConfirmResult = "yes" | "expired";

/** How long a confirm link works, and when an unconfirmed address is removed. */
export const CONFIRM_DAYS = 7;
