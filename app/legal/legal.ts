import { PRIVACY_EMAIL, SUPPORT_EMAIL } from "../../shared/contact";

// The privacy policy and terms (H2, owner's choices 2026-12-09): who runs Fennl, how to reach
// them, and when the wording last changed. A big change is emailed 30 days ahead (choice 10).

export const LEGAL = {
  company: "Terrastak LLC",
  place: "South Carolina, USA",
  /** Everything but privacy requests (owner's choice 2026-12-10: fennl.app addresses). */
  email: SUPPORT_EMAIL,
  /** Privacy requests (the owner's own policy, 2026-12-10). */
  privacyEmail: PRIVACY_EMAIL,
  /**
   * Terrastak LLC's mailing address. The documents' placeholder for now (owner's choice
   * 2026-12-10: "I don't want to hold up testing"); the real one when the owner sends it.
   */
  mailingAddress: "123 Main St, Somewhere, SC 12345" as string | null,
  /** When the privacy policy took effect. */
  effective: "December 9, 2026",
  /** When the policy and terms last changed, as shown on both pages. */
  updated: "December 10, 2026",
} as const;

export const PRIVACY_PATH = "/privacy";
export const TERMS_PATH = "/terms";
