/**
 * Ask for an invite (U57): what the admin console's Codes and sign-up shows of the people who
 * asked for a beta invite on the front page. Dates are ISO strings.
 */
export interface AdminInviteRequest {
  id: string;
  email: string;
  createdAt: string;
  /** When an admin marked it invited, or null. */
  invitedAt: string | null;
}

/** How the front page's Ask for an invite came out: the page's words for each. */
export type AskResult = "yes" | "invalid" | "busy";
