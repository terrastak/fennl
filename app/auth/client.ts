import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/** Talks to Better Auth on this same site, at /api/auth. Sessions live in an http-only cookie. */
export const authClient = createAuthClient({
  basePath: "/api/auth",
  // Mirrors the extra account fields in worker/auth/options.ts, so they're typed here too.
  plugins: [
    inferAdditionalFields({
      user: {
        colorScheme: { type: "string", required: false },
        units: { type: "string", required: false },
        // How steps show the ingredients they use (U70).
        stepIngredients: { type: "string", required: false },
        hideNutrition: { type: "boolean", required: false },
        // Sharper photos from the web for imported recipes turned off (U44).
        sharperPhotosOff: { type: "boolean", required: false },
        printOptions: { type: "string", required: false },
        // The left panel's quick searches (U18), as JSON (shared/quickSearches.ts).
        quickSearches: { type: "string", required: false },
        // How the recipe list starts on a device that hasn't chosen (U43), as JSON.
        listViews: { type: "string", required: false },
        // The recipe list's columns on a larger screen (U43 part 2), as JSON.
        listColumns: { type: "string", required: false },
        // What Fennl's browser button does with a page that needs an AI import (U55 part 5).
        extensionAi: { type: "string", required: false },
        // Suspended by an admin (H2 part 3).
        suspendedAt: { type: "date", required: false },
        suspensionMessage: { type: "string", required: false },
        suspensionBlocksExport: { type: "boolean", required: false },
        mustChangePassword: { type: "boolean", required: false },
        // Emails to the address stopped arriving (phase U14): "bounced", "complained" or
        // "suppressed", else null.
        emailProblem: { type: "string", required: false },
      },
    }),
  ],
});

export const { useSession } = authClient;

/** Where links in account emails send people after they've been opened. */
export const AFTER_VERIFY_PATH = "/email-confirmed";
export const RESET_PASSWORD_PATH = "/reset-password";
