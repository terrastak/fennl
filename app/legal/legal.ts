// The privacy policy and terms (H2, owner's choices 2026-12-09): who runs Fennl, how to reach
// them, and when the wording last changed. A big change is emailed 30 days ahead (choice 10).

export const LEGAL = {
  company: "Terrastak LLC",
  place: "South Carolina, USA",
  /** Everything but privacy requests (owner's choice 2026-12-10: fennl.app addresses). */
  email: "support@fennl.app",
  /** Privacy requests (the owner's own policy, 2026-12-10). */
  privacyEmail: "privacy@fennl.app",
  /** Terrastak LLC's mailing address, shown in the privacy policy once the owner gives it. */
  mailingAddress: null as string | null,
  /** When the privacy policy took effect. */
  effective: "December 9, 2026",
  /** When the policy and terms last changed, as shown on both pages. */
  updated: "December 9, 2026",
} as const;

export const PRIVACY_PATH = "/privacy";
export const TERMS_PATH = "/terms";
