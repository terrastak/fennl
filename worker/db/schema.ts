/**
 * Fennl's server database tables (Cloudflare D1), defined with Drizzle.
 *
 * To change the database, edit this file and run `npm run db:generate`. That writes a new
 * migration in worker/db/migrations; commit it with the change. Never edit a migration that has
 * already been merged: write a new one instead.
 *
 * Better Auth's tables (users, sessions, sign-in accounts, verification tokens, rate limits) live
 * in ./auth-schema.ts, which `npm run auth:generate` writes from worker/auth/options.ts. Rerun it
 * after changing Better Auth's settings or version, then `npm run db:generate`.
 */
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { organization, user } from "./auth-schema";

export * from "./auth-schema";

// ---------------------------------------------------------------------------------------------
// Fennl's own tables.
// ---------------------------------------------------------------------------------------------

/**
 * Every tier limit, editable from the admin console without a deploy (CLAUDE.md, "Free").
 * Keys are listed in shared/entitlements.ts (LIMIT_KEYS). A null value means "no limit".
 * The "trial" tier holds the lower image quotas used while a paid plan is trialing.
 */
export const planLimits = sqliteTable(
  "plan_limits",
  {
    tier: text("tier").notNull(),
    key: text("key").notNull(),
    value: integer("value"),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  },
  (table) => [primaryKey({ columns: [table.tier, table.key] })],
);

/** A per-household exception to one limit, which beats the tier's value until it expires. */
export const limitOverride = sqliteTable(
  "limit_override",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: integer("value"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
    note: text("note"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  // One override per limit per household; also serves lookups by household.
  (table) => [uniqueIndex("limit_override_household_key_unique").on(table.householdId, table.key)],
);

/**
 * Every admin action, append-only (CLAUDE.md, "Admin console"). Database triggers (migration
 * 0006) refuse updates and deletes, and each row is also copied to the AUDIT_LOG R2 bucket under
 * a retention lock. Ids aren't foreign keys, so deleting an account never touches the log.
 */
export const adminAuditLog = sqliteTable("admin_audit_log", {
  id: text("id").primaryKey(),
  adminUserId: text("admin_user_id").notNull(),
  action: text("action").notNull(),
  targetUserId: text("target_user_id"),
  reason: text("reason"),
  /** JSON: what changed, plus the request's IP address, country and browser. */
  details: text("details"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

/**
 * Codes that give a household free Premium (phase B5): beta invites and promo codes. A code gives
 * Premium until a set date (access_until; everyone who used it keeps Premium until then, and
 * moving the date moves it for all of them), for a number of days from when each person uses it
 * (access_days), or with no end date (neither set). At most one of the two is set. Codes are
 * never deleted, only disabled.
 * Discounts on the price are Stripe promotion codes, not these (Stage I).
 */
export const promoCode = sqliteTable("promo_code", {
  id: text("id").primaryKey(),
  /** What people type, stored in capitals. Matching ignores case and spaces. */
  code: text("code").notNull().unique(),
  /** The admin's own name for it, for example "Beta testers, first wave". */
  label: text("label").notNull(),
  /** "individual" or "household". */
  tier: text("tier").notNull(),
  accessUntil: integer("access_until", { mode: "timestamp_ms" }),
  accessDays: integer("access_days"),
  /** Whether the code lets someone create an account while sign-up is invite-only. */
  allowsSignUp: integer("allows_sign_up", { mode: "boolean" }).notNull(),
  /** How many people may use it (null: no limit), and how many have. */
  maxUses: integer("max_uses"),
  uses: integer("uses").notNull().default(0),
  /** The last moment it can be used (null: no deadline). */
  redeemBy: integer("redeem_by", { mode: "timestamp_ms" }),
  disabledAt: integer("disabled_at", { mode: "timestamp_ms" }),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

/**
 * Premium a household got from a code: one row each time someone uses one. The entitlement
 * service reads these (worker/entitlements). ends_at is null for "until a date" codes, whose end
 * is always the code's current access_until, and for codes with no end date.
 */
export const premiumGrant = sqliteTable(
  "premium_grant",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Who used the code. */
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    promoCodeId: text("promo_code_id")
      .notNull()
      .references(() => promoCode.id),
    tier: text("tier").notNull(),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
    endsAt: integer("ends_at", { mode: "timestamp_ms" }),
    /** Set when an admin ends it early (disabling a code and ending its access). */
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    // Each person can use a given code once.
    uniqueIndex("premium_grant_user_code_unique").on(table.userId, table.promoCodeId),
    index("premium_grant_household_idx").on(table.householdId),
    index("premium_grant_code_idx").on(table.promoCodeId),
  ],
);

/**
 * App-wide switches the admin console can change without a deploy. Keys and their defaults are in
 * worker/settings/settings.ts.
 */
export const appSetting = sqliteTable("app_setting", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
});

/**
 * The browsers someone uses Fennl in (phase B6). A device is a browser profile, not a physical
 * device: the app makes a random ID on first run and keeps it in the browser's storage, so a
 * private window or cleared site data is a new device (CLAUDE.md, "Tables"). The household's
 * max_devices entitlement caps how many are active at once; revoked rows are kept for history.
 */
export const device = sqliteTable(
  "device",
  {
    /** Made by the browser. Unique per person (two accounts can share one browser). */
    id: text("id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    householdId: text("household_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** "Safari on iPhone", from the browser's user agent. */
    label: text("label").notNull(),
    /** The sign-in session this browser last used, so signing the device out can end it. */
    sessionId: text("session_id"),
    firstSeenAt: integer("first_seen_at", { mode: "timestamp_ms" }).notNull(),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).notNull(),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    /** Why: "taken_over", "signed_out" (from the device list) or "replaced" (same browser, new ID). */
    revokedReason: text("revoked_reason"),
    /**
     * This browser's latest synced change: when it was made by the browser's clock, and the time
     * the server gave it, so its next change lands after it (worker/sync/clock.ts).
     */
    lastChangeAt: integer("last_change_at"),
    lastChangeTime: integer("last_change_time"),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index("device_household_idx").on(table.householdId),
    index("device_session_idx").on(table.sessionId),
  ],
);

/**
 * Every change to an account's email address (phase B7a), kept so support can see the history and
 * put back an earlier address after a takeover. A change waits for the link sent to the new
 * address (token_hash, until expires_at); the address changes only when it's opened. Restores by
 * an admin take effect at once and have no token. Never deleted while the account exists.
 */
export const emailChange = sqliteTable(
  "email_change",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** "change" (waits for the new address to be verified) or "restore" (by an admin, at once). */
    kind: text("kind").notNull(),
    oldEmail: text("old_email").notNull(),
    /** When the old address had been verified, so a restore can put that date back. */
    oldEmailVerifiedAt: integer("old_email_verified_at", { mode: "timestamp_ms" }),
    newEmail: text("new_email").notNull(),
    /** The admin who started it; null when the person did it themselves. */
    adminUserId: text("admin_user_id"),
    /** SHA-256 of the link's secret. The secret itself is only ever in the email. */
    tokenHash: text("token_hash").unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
    /** When the new address took effect. */
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    /** When a newer request, a restore or a cancel replaced this one before it was used. */
    cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("email_change_user_idx").on(table.userId)],
);

/**
 * Messages sent from the app's feedback page (phase B8), read in the admin console's inbox. Kept
 * for the beta; the person who sent one can't delete it. Where a message stands follows the
 * dates (shared/feedback.ts): read when an admin first opens it, replied when they reply (or
 * mark it), done when nothing more is needed.
 */
export const feedback = sqliteTable(
  "feedback",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    householdId: text("household_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    message: text("message").notNull(),
    /** The page they were on, for example "/settings". */
    page: text("page"),
    appVersion: text("app_version"),
    /** "Safari on iPhone", from the browser's user agent (kept too, for looking into bugs). */
    device: text("device").notNull(),
    userAgent: text("user_agent"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    readAt: integer("read_at", { mode: "timestamp_ms" }),
    repliedAt: integer("replied_at", { mode: "timestamp_ms" }),
    doneAt: integer("done_at", { mode: "timestamp_ms" }),
    /** A private note, only for admins. */
    note: text("note"),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("feedback_created_idx").on(table.createdAt),
    index("feedback_user_idx").on(table.userId),
  ],
);

// ---------------------------------------------------------------------------------------------
// Recipes and what hangs off them (phase C3). The shape is shared/recipe.ts; how devices send
// and fetch changes is shared/sync.ts and worker/sync/.
//
// Every row here syncs, so every row has updated_at, deleted_at (rows are never deleted while
// the account exists; deleting fills deleted_at) and server_seq. server_seq comes from the one
// sync_counter row: every accepted change takes the next number, so a device asks for "changes
// after N". field_times keeps, per field, when that field was last changed (milliseconds, in the
// server's clock): a change to a field is kept only if it was made later than the one stored
// ("last change wins", field by field).
//
// Every row carries owner_user_id: the person who owns the recipe it belongs to, which never
// changes. Devices fetch changes per owner (one cursor for each person in the household), and
// access is "the owner is in the caller's household" (CLAUDE.md, "Data model rules").
// ---------------------------------------------------------------------------------------------

/** One row: the last server_seq handed out. */
export const syncCounter = sqliteTable("sync_counter", {
  id: integer("id").primaryKey(),
  value: integer("value").notNull(),
});

/**
 * A recipe. Each field of shared/recipe.ts's RecipeContent is one column; lists and groups of
 * values (ingredients, times, source...) are JSON text.
 */
/**
 * The columns holding a recipe's text (RECIPE_TEXT_FIELDS), counted by text_bytes. Never change
 * this list: it would rebuild the generated column and its index (not an add-only migration).
 */
const TEXT_COLUMNS = [
  "title",
  "description",
  "ingredients",
  "directions",
  "times",
  "servings",
  "source",
  "notes",
  "difficulty",
  "difficulty_text",
  "nutrition",
];

export const recipe = sqliteTable(
  "recipe",
  {
    id: text("id").primaryKey(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** A copy kept after a household split: the recipe it was copied from (phase G1c). */
    copiedFrom: text("copied_from"),
    title: text("title").notNull(),
    description: text("description").notNull(),
    /** JSON: IngredientLine[]. */
    ingredients: text("ingredients").notNull(),
    /** JSON: DirectionStep[]. */
    directions: text("directions").notNull(),
    /** JSON: RecipeTimes. */
    times: text("times").notNull(),
    /** JSON: RecipeServings. */
    servings: text("servings").notNull(),
    /** JSON: RecipeSource. */
    source: text("source").notNull(),
    notes: text("notes").notNull(),
    /**
     * JSON: NoteLink[] (shared/recipe.ts), the notes' lines linked to recipes, matched to their
     * line by its words (shared/noteLines.ts); null when none (U28). Not counted in text_bytes.
     */
    noteLinks: text("note_links"),
    difficulty: text("difficulty"),
    difficultyText: text("difficulty_text"),
    /** JSON: RecipeNutrition, or null. */
    nutrition: text("nutrition"),
    /** JSON: RecipeImport, or null. Set when the recipe is created. */
    import: text("import"),
    /**
     * JSON: RecipeScale (shared/scale.ts), or null when shown as written (phase F1). Shared by the
     * household and kept until someone changes it back; not part of the recipe's text.
     */
    scale: text("scale"),
    /** JSON: when each field last changed, { "title": 1791331703372, ... }. */
    fieldTimes: text("field_times").notNull(),
    /**
     * JSON: who last changed each recipe field, { "title": "<user id>", ... } (U27 part 3), so
     * Done on a draft can name a partner who changed the same part. Null, or missing a field,
     * for changes made before it was kept.
     */
    fieldBy: text("field_by"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    /** Who last changed it (the owner or their partner). Null if that account was deleted. */
    updatedByUserId: text("updated_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    /** In Trash since then (phase C9). */
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    /**
     * Deleted for good (phase C9): 30 days in Trash, or Trash emptied. Its content is wiped and it
     * can't come back; the row stays so every device removes it too.
     */
    expungedAt: integer("expunged_at", { mode: "timestamp_ms" }),
    /**
     * When its version history first reached the plan's history_versions_kept and its oldest
     * version went (U66), in milliseconds; null until then. Not synced.
     */
    historyTrimmedAt: integer("history_trimmed_at"),
    serverSeq: integer("server_seq").notNull(),
    /**
     * Bytes of recipe text (phase C11): every RECIPE_FIELDS column as stored, the way
     * recipeBytes (shared/recipe.ts) counts it; 0 once deleted for good. Worked out by the
     * database, so no write can forget it.
     */
    textBytes: integer("text_bytes").generatedAlwaysAs(
      sql`case when expunged_at is null then ${sql.raw(
        TEXT_COLUMNS.map((c) => `coalesce(length(cast(${c} as blob)), 0)`).join(" + "),
      )} else 0 end`,
      { mode: "virtual" },
    ),
  },
  (table) => [
    index("recipe_owner_seq_idx").on(table.ownerUserId, table.serverSeq),
    // A household's recipe count and text size, read from the index alone (phase C11).
    index("recipe_owner_usage_idx").on(table.ownerUserId, table.deletedAt, table.textBytes),
  ],
);

/** One person's rating, favorite and signed note on a recipe (shared/recipe.ts RecipeOpinion). */
export const recipeOpinion = sqliteTable(
  "recipe_opinion",
  {
    recipeId: text("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The recipe's owner (copied from the recipe; never changes). */
    ownerUserId: text("owner_user_id").notNull(),
    rating: integer("rating"),
    favorite: integer("favorite", { mode: "boolean" }).notNull(),
    note: text("note").notNull(),
    fieldTimes: text("field_times").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    serverSeq: integer("server_seq").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.recipeId, table.userId] }),
    index("recipe_opinion_owner_seq_idx").on(table.ownerUserId, table.serverSeq),
  ],
);

/** "Made it" on a day, by someone in the household (shared/recipe.ts RecipeMade). */
export const recipeMade = sqliteTable(
  "recipe_made",
  {
    id: text("id").primaryKey(),
    recipeId: text("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    /** Who made it. */
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The recipe's owner (copied from the recipe; never changes). */
    ownerUserId: text("owner_user_id").notNull(),
    /** "2026-10-03", in the person's own calendar. */
    madeOn: text("made_on").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    serverSeq: integer("server_seq").notNull(),
  },
  (table) => [
    index("recipe_made_owner_seq_idx").on(table.ownerUserId, table.serverSeq),
    index("recipe_made_recipe_idx").on(table.recipeId),
  ],
);

/**
 * A note added to a recipe in Fennl (shared/recipe.ts RecipeNote; U7): one entry, signed and dated
 * by whoever wrote it. Only its writer changes or removes it (worker/sync/push.ts).
 */
export const recipeNote = sqliteTable(
  "recipe_note",
  {
    id: text("id").primaryKey(),
    recipeId: text("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    /** Who wrote it. */
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The recipe's owner (copied from the recipe; never changes). */
    ownerUserId: text("owner_user_id").notNull(),
    text: text("text").notNull(),
    /** JSON: NoteLink[], its lines linked to recipes (U28), or null when none. */
    links: text("links"),
    /** When it was added (the change's time on the server's clock). */
    writtenAt: integer("written_at", { mode: "timestamp_ms" }).notNull(),
    /** When its words last changed after that, or null. */
    editedAt: integer("edited_at", { mode: "timestamp_ms" }),
    /** When each field (text, links, deleted) last changed, for "last change wins". */
    fieldTimes: text("field_times").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    serverSeq: integer("server_seq").notNull(),
  },
  (table) => [
    index("recipe_note_owner_seq_idx").on(table.ownerUserId, table.serverSeq),
    index("recipe_note_recipe_idx").on(table.recipeId),
  ],
);

/**
 * A category, owned by one person (shared/recipe.ts Category). parent_id points at another of
 * the same person's categories; it isn't a database reference, so a parent and child created
 * together can arrive in either order.
 */
export const category = sqliteTable(
  "category",
  {
    id: text("id").primaryKey(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    parentId: text("parent_id"),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull(),
    fieldTimes: text("field_times").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    serverSeq: integer("server_seq").notNull(),
  },
  (table) => [index("category_owner_seq_idx").on(table.ownerUserId, table.serverSeq)],
);

/**
 * A recipe filed in a category. The category is always one of the recipe owner's (CLAUDE.md,
 * "Recipe ownership in households"). Removing it from the category fills deleted_at.
 */
export const recipeCategory = sqliteTable(
  "recipe_category",
  {
    recipeId: text("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => category.id, { onDelete: "cascade" }),
    /** The recipe's owner, who also owns the category. */
    ownerUserId: text("owner_user_id").notNull(),
    fieldTimes: text("field_times").notNull(),
    /**
     * Who last added or took out the link (U27 part 3), so Done on a draft asks about a partner's
     * change, never the person's own. Null for links last changed before it was kept.
     */
    updatedByUserId: text("updated_by_user_id"),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    serverSeq: integer("server_seq").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.recipeId, table.categoryId] }),
    index("recipe_category_owner_seq_idx").on(table.ownerUserId, table.serverSeq),
  ],
);

/**
 * One stored photo per owner (phase D1). Photos are owned by a person and shared through their
 * household, like recipes (CLAUDE.md, "Recipe ownership in households"). A photo on a recipe is
 * owned by the recipe's owner, whoever added it (decided 2026-10-09), so it stays with the
 * recipe in a household split. The image is stored in R2 under "<owner>/<hash>" and named by its
 * content hash, so the same picture uploaded twice by one person is one row and counts once.
 *
 * A household's photo usage is the sum over its members' rows that aren't deleted, read from one
 * index (image_owner_usage_idx), as recipe usage is (worker/limits/usage.ts); there is no separate
 * counter to drift when someone joins or leaves. deleted_at is filled when a photo is removed
 * (no longer used, or after the 90-day grace period); purged_at when the housekeeping job deletes
 * its R2 objects (phase D3, worker/images/housekeeping.ts).
 */
export const image = sqliteTable(
  "image",
  {
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** SHA-256 of the file's bytes, lowercase hex. */
    hash: text("hash").notNull(),
    bytes: integer("bytes").notNull(),
    /** From the file's own bytes, never from what the browser said (shared/images.ts). */
    contentType: text("content_type").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    /**
     * Size of the small copy for lists (phase D2), stored in R2 as "<owner>/<hash>.thumb", or null
     * if there isn't one. It doesn't count towards the quota (it's a few percent of the photo).
     */
    thumbBytes: integer("thumb_bytes"),
    /**
     * When the housekeeping job started deleting its R2 objects (phase D3). While that's under way
     * the same photo can't be added again (worker/images/images.ts, countImage).
     */
    purgedAt: integer("purged_at", { mode: "timestamp_ms" }),
    /**
     * Kept until then (U27 part 3): set to a week after a draft that showed it was thrown away,
     * applied or moved to Trash with its recipe, so the usual 7 days start when the draft let go.
     */
    heldUntil: integer("held_until", { mode: "timestamp_ms" }),
  },
  (table) => [
    primaryKey({ columns: [table.ownerUserId, table.hash] }),
    index("image_owner_usage_idx").on(table.ownerUserId, table.deletedAt, table.bytes),
    index("image_hash_idx").on(table.hash),
  ],
);

/**
 * A photo on a recipe (phase D2), synced like the recipe's category links. Owned by the recipe's
 * owner (owner_user_id), as is the image it shows; added_by_user_id is who added it. The first
 * photo by sort_order is the cover. role "import_original": a card or page photo kept from an
 * import (phase E), out of the gallery. Removing it fills deleted_at.
 */
export const recipePhoto = sqliteTable(
  "recipe_photo",
  {
    id: text("id").primaryKey(),
    recipeId: text("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    /** The recipe's owner, who also owns the image. */
    ownerUserId: text("owner_user_id").notNull(),
    imageHash: text("image_hash").notNull(),
    role: text("role").notNull(),
    /** Size of the photo as stored, so a page can make room for it before it arrives. */
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    sortOrder: real("sort_order").notNull(),
    addedByUserId: text("added_by_user_id").notNull(),
    /** When it was taken, by the camera's clock read as UTC (phase D4); null when unknown. */
    takenAt: integer("taken_at"),
    /** "fennl" or "person": who put it where it is (phase D4); null when just added. */
    arrangedBy: text("arranged_by"),
    fieldTimes: text("field_times").notNull(),
    /** Who last added, moved or removed it (U27 part 3; as recipe_category's). Null before. */
    updatedByUserId: text("updated_by_user_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    serverSeq: integer("server_seq").notNull(),
  },
  (table) => [
    index("recipe_photo_owner_seq_idx").on(table.ownerUserId, table.serverSeq),
    index("recipe_photo_recipe_idx").on(table.recipeId, table.deletedAt),
    // Whether anything still shows an image (phase D3).
    index("recipe_photo_image_idx").on(table.ownerUserId, table.imageHash, table.deletedAt),
  ],
);

/**
 * What the AI made of a recipe's photos (phase D4; shared/photoOrder.ts), kept so the same photos
 * are never sent to it twice: `photos_key` is the gallery's images, sorted; `labels` is the
 * checked answer (PhotoLabels). One row per recipe, replaced when its photos change. Removed
 * with the recipe.
 */
export const photoArrangement = sqliteTable("photo_arrangement", {
  recipeId: text("recipe_id")
    .primaryKey()
    .references(() => recipe.id, { onDelete: "cascade" }),
  photosKey: text("photos_key").notNull(),
  labels: text("labels").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

/**
 * The 90-day photo grace period (phase D3; CLAUDE.md, "Lapsed subscriptions"): a person's photos
 * are in a household without photos (images_enabled), so they stay viewable and downloadable
 * until delete_after, then they're deleted. One open row per person (ended_at null); ended when
 * photos are allowed again ("premium") or once they're deleted ("deleted"). Kept afterwards as a
 * record. reminded_days: the last reminder sent, in days left (90 for the first notice).
 */
export const photoGrace = sqliteTable(
  "photo_grace",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    deleteAfter: integer("delete_after", { mode: "timestamp_ms" }).notNull(),
    remindedDays: integer("reminded_days").notNull(),
    endedAt: integer("ended_at", { mode: "timestamp_ms" }),
    endedReason: text("ended_reason"),
  },
  (table) => [
    uniqueIndex("photo_grace_open_idx")
      .on(table.userId)
      .where(sql`${table.endedAt} is null`),
  ],
);

/**
 * One import of one recipe (phase E1): who, when, from what, how far it got, the draft
 * (shared/importDraft.ts) and, once the person saves it, the recipe. A file with many recipes (a
 * Paprika library, a PDF of several) is one job per recipe sharing a batch_id, so each row stays
 * well under D1's size limit. The recipe records the job in its `import` (shared/recipe.ts).
 *
 * status: "reading" (the importer is working), "ready" (a draft waits for review), "saved",
 * "discarded", or "failed" (error says why).
 */
export const importJob = sqliteTable(
  "import_job",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    batchId: text("batch_id"),
    /** One of IMPORT_SOURCES (shared/recipe.ts). */
    source: text("source").notNull(),
    status: text("status").notNull(),
    /** The draft as JSON, once read. */
    draft: text("draft"),
    /** What was imported, as JSON: file names and sizes, the page's address, image hashes. */
    provenance: text("provenance").notNull(),
    error: text("error"),
    /** The recipe it became. Recipes are never hard-deleted, so no foreign key is needed. */
    recipeId: text("recipe_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("import_job_household_idx").on(table.householdId, table.createdAt),
    index("import_job_batch_idx").on(table.batchId),
    // Photo housekeeping asks whether a person's waiting drafts hold a photo (phase E9).
    index("import_job_user_status_idx").on(table.userId, table.status),
  ],
);

/**
 * Chrome extensions connected to an account (phase E5, decided 2026-10-12: "connect once"). The
 * person confirms in Fennl, and the extension gets a key of its own that can only send pages to
 * import and say who it's connected to (worker/extension/). Only a hash of the key is kept. A
 * key stops working when it's removed in Settings, unused for 90 days, or the account's password
 * changes (password_marker no longer matches).
 */
export const extensionLink = sqliteTable(
  "extension_link",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** "Chrome on Mac", from the browser that connected it. */
    label: text("label").notNull(),
    /** SHA-256 of the key, as hex. The key itself is never stored. */
    keyHash: text("key_hash").notNull().unique(),
    /** A hash of the account's password hash when connected (null: no password). */
    passwordMarker: text("password_marker"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }).notNull(),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    /** Why: "removed" (Settings), "disconnected" (the extension), "unused", "password_changed". */
    revokedReason: text("revoked_reason"),
  },
  (table) => [index("extension_link_user_idx").on(table.userId)],
);

/**
 * A person's saved searches (phase C13b; shared/savedSearch.ts): a name and the recipe list's
 * address query. Their own, not shared with the household, and kept as a plain list, not as
 * synced records: they are small and rarely changed, and saving one needs a connection.
 */
export const savedSearch = sqliteTable(
  "saved_search",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** The search as an address query ("q=soup&time=30"), without the "?". */
    query: text("query").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("saved_search_user_idx").on(table.userId)],
);

/**
 * Pairs of recipes a person said are not duplicates (phase C14; shared/duplicates.ts), so the
 * duplicate finder doesn't offer them again. Their own, kept with the account like saved
 * searches. The pair is stored with the smaller id first. No link to the recipes: a pair about a
 * recipe that has since gone is simply never offered.
 */
export const duplicateDismissal = sqliteTable(
  "duplicate_dismissal",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    recipeA: text("recipe_a").notNull(),
    recipeB: text("recipe_b").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.recipeA, table.recipeB] })],
);

/**
 * Earlier versions of recipes (phase E13, the first piece of G2's version history): the recipe as
 * it was before importing again from Paprika changed it, kept on every plan as import safety
 * (owner's choice 2026-10-21) until someone in the household chooses which version to keep. Not
 * synced records: the recipe page asks for them. `snapshot` is JSON: the RECIPE_FIELDS as they
 * were, and the importing person's rating and note (VersionSnapshot, shared/versions.ts).
 * Removed with the recipe when it's deleted for good, and with its owner's account.
 */
export const recipeVersion = sqliteTable(
  "recipe_version",
  {
    id: text("id").primaryKey(),
    recipeId: text("recipe_id").notNull(),
    /** The recipe's owner, so access is checked like the recipe's. */
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    snapshot: text("snapshot").notNull(),
    /** Why it was kept: "paprika_update". */
    reason: text("reason").notNull(),
    /** Who made the change that replaced it (the person importing). */
    authorUserId: text("author_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("recipe_version_recipe_idx").on(table.recipeId)],
);

/**
 * Drafts (U27 part 3; shared/drafts.ts, worker/drafts/): what a person changed in the recipe
 * editor and hasn't applied with Done yet, one per person per recipe, with no time limit. The
 * person's own: no other person ever reads it. Removed when the recipe goes to Trash (for every
 * person), when the recipe is deleted for good, when the recipe's owner is no longer in the
 * person's household, and with the person's account. Photos it shows count as in use for photo
 * housekeeping.
 */
export const recipeDraft = sqliteTable(
  "recipe_draft",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The recipe, saved or not yet created. No foreign key: a new recipe has no row yet. */
    recipeId: text("recipe_id").notNull(),
    /** The recipe's owner; for a new recipe, the person. Housekeeping and visibility use it. */
    ownerUserId: text("owner_user_id").notNull(),
    /** No recipe existed when it was last written. */
    isNew: integer("is_new", { mode: "boolean" }).notNull(),
    /** JSON: DraftData (shared/drafts.ts). */
    content: text("content").notNull(),
    /**
     * A new recipe's text size as recipeBytes counts it, for the plan's limits (a new recipe's
     * drafts count toward the room left for recipes); 0 for a saved recipe's draft.
     */
    textBytes: integer("text_bytes").notNull().default(0),
    startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
    /** The latest edit, by the device's clock moved onto the server's. The newest edit wins. */
    editedAt: integer("edited_at", { mode: "timestamp_ms" }).notNull(),
    /**
     * The same edit by the writing device's own clock, as it sent it, so that device can remove
     * exactly its version after Done or Discard without having heard back about it.
     */
    deviceEditedAt: integer("device_edited_at"),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    /** From the sync counter on every write, for GET /api/drafts?since= (never out of order). */
    serverSeq: integer("server_seq").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.recipeId] }),
    index("recipe_draft_recipe_idx").on(table.recipeId),
    index("recipe_draft_owner_idx").on(table.ownerUserId),
    index("recipe_draft_user_seq_idx").on(table.userId, table.serverSeq),
  ],
);

/**
 * Every call to the AI (phase E7; CLAUDE.md, "AI import"), metered per household: which model,
 * the tokens it used and what that cost, estimated from the provider's prices (worker/ai/). A
 * row is written before the call, so the monthly limits are checked in the same statement that
 * counts the call, then filled in when the answer arrives. No foreign keys: the record of what
 * was spent stays when an account is removed.
 */
export const aiUsage = sqliteTable(
  "ai_usage",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id").notNull(),
    userId: text("user_id").notNull(),
    importJobId: text("import_job_id"),
    /**
     * "read" (a new import), "second_look" (the stronger model, automatically), "reread", "find"
     * (the recipes in a PDF, E12).
     */
    purpose: text("purpose").notNull(),
    /** 1 when it counts as one of the household's AI imports this month (ai_imports_per_month). */
    countsAsImport: integer("counts_as_import").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    /** "pending" (waiting for the answer), "ok", "refused", "cut_off", "bad_output", "failed". */
    status: text("status").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    /** The estimated cost in millionths of a US dollar. */
    costMicroUsd: integer("cost_micro_usd").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("ai_usage_household_idx").on(table.householdId, table.createdAt),
    index("ai_usage_created_idx").on(table.createdAt),
  ],
);

/**
 * How an AI-read draft turned out (decided by the owner 2026-10-19; shared/aiOutcome.ts): saved,
 * discarded or never reviewed, and, when saved, how close each model's answer was to what the
 * person kept. Only scores, never the recipe. Kept two years (worker/ai/outcomes.ts) and shown in
 * the admin console by month, quarter and year, so the stronger model's cost can be judged on
 * real imports. No foreign keys: the record stays when a draft or an account is removed.
 */
export const aiOutcome = sqliteTable(
  "ai_outcome",
  {
    id: text("id").primaryKey(),
    /** One outcome per draft. */
    importJobId: text("import_job_id").notNull().unique(),
    /** Where the recipe came from: "website", "photo", "screenshot", "pdf", "text". */
    source: text("source").notNull(),
    /** "saved", "discarded" or "expired". */
    outcome: text("outcome").notNull(),
    /** The reads in order: "read", "read+second_look", "read+second_look+reread"... */
    path: text("path").notNull(),
    /** A short fingerprint of Fennl's instructions and second-look rules at the time. */
    setup: text("setup").notNull(),
    /** JSON: each answer's model and, when saved, how close it was (shared/aiOutcome.ts). */
    reads: text("reads").notNull(),
    /** Lines the person changed, added or removed from what they were shown (saved only). */
    linesFixed: integer("lines_fixed"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    decidedAt: integer("decided_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("ai_outcome_decided_idx").on(table.decidedAt)],
);

/**
 * Browsers that asked for timer alerts with the phone locked (U10, owner's choices 2026-10-28;
 * worker/push/). One per person per browser (device id, as in the device registry): the address
 * the browser's push service gave it and the keys that encrypt what's sent there. Not synced
 * records: the person's own, gone with the account or when they turn alerts off.
 */
export const pushSubscription = sqliteTable(
  "push_subscription",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: text("device_id").notNull(),
    /** The push service's address for this browser (Apple, Google, Mozilla or Microsoft). */
    endpoint: text("endpoint").notNull(),
    /** The browser's public key and secret for encrypting (base64url). */
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.deviceId] }),
    index("push_subscription_endpoint_idx").on(table.endpoint),
  ],
);

/**
 * Timers that alert the browser that started them when they finish (U10;
 * worker/push/timerAlerts.ts). The id is the timer's own, made on the device. A delayed queue
 * message wakes the Worker at `ends_at`; +1 min moves `ends_at` (the earlier message then finds
 * it changed and does nothing), Stop sets `cancelled_at`. Removed a day after they end.
 */
export const timerAlert = sqliteTable(
  "timer_alert",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    deviceId: text("device_id").notNull(),
    /** What it's for ("Bake 25 to 30 minutes") and the recipe, shown in the alert. */
    label: text("label").notNull(),
    recipeTitle: text("recipe_title").notNull(),
    /** The page the timer was started on, which the alert opens. */
    path: text("path").notNull(),
    endsAt: integer("ends_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    sentAt: integer("sent_at", { mode: "timestamp_ms" }),
    cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index("timer_alert_ends_idx").on(table.endsAt),
  ],
);

/**
 * Every email sent to an account (U14; worker/email/delivery.ts), and what became of it: the
 * email service's events (POST /api/email/events) move `status` on. Never the email's words.
 * No foreign key, so the record of a mistyped sign-up address outlives the account removed 24
 * hours later (U15 shows it). Removed 90 days after sending by the hourly job.
 */
export const emailMessage = sqliteTable(
  "email_message",
  {
    id: text("id").primaryKey(),
    /** The email service's id for it (Resend's; "dev-..." in the local outbox). */
    providerId: text("provider_id"),
    userId: text("user_id").notNull(),
    /** Which email it was (shared/emailDelivery.ts, EmailKind). */
    kind: text("kind").notNull(),
    /** The address it went to, lower case (the account's address may change later). */
    toAddress: text("to_address").notNull(),
    sentAt: integer("sent_at", { mode: "timestamp_ms" }).notNull(),
    /** shared/emailDelivery.ts, EmailDeliveryStatus. */
    status: text("status").notNull(),
    /** When the event that set `status` happened, so an older event arriving late is ignored. */
    statusAt: integer("status_at", { mode: "timestamp_ms" }).notNull(),
    /** The mail server's reason for a bounce, or why it wasn't sent (at most 500 characters). */
    detail: text("detail"),
    /** The subject, as sent (U26). Null for emails recorded before U26. */
    subject: text("subject"),
    /**
     * Fennl's copy of the email as sent (U26), its HTML with any link that works like a key to
     * the account (verifying an address, choosing a password) replaced by a note. Null before U26.
     */
    copyHtml: text("copy_html"),
    /**
     * SHA-256 of what identifies the email's link when it's used (U26): the token in a verify or
     * reset link, or the ref on a photo email's Account link. Null for emails without one.
     */
    linkRef: text("link_ref"),
    /** When the email's link did its job (U26): address verified, password chosen, page opened. */
    linkUsedAt: integer("link_used_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("email_message_provider_idx").on(table.providerId),
    index("email_message_link_idx").on(table.linkRef),
    index("email_message_user_idx").on(table.userId, table.sentAt),
    index("email_message_sent_idx").on(table.sentAt),
  ],
);

/**
 * Things that happened on an account that no other table keeps (U15; shared/accountEvents.ts):
 * something refused because of a limit, a failed sign-in (only the time and the browser, never
 * what was typed), a sign-in, a device taking over from another, and an import that failed.
 * The admin console's account page reads them. Removed 90 days after they happened by the hourly
 * job, and with the account.
 */
export const accountEvent = sqliteTable(
  "account_event",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** shared/accountEvents.ts, AccountEventKind. */
    kind: text("kind").notNull(),
    /** JSON: what the kind records (AccountEventDetails). */
    details: text("details").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("account_event_user_idx").on(table.userId, table.createdAt),
    index("account_event_created_idx").on(table.createdAt),
  ],
);

/**
 * Premium given to one person's household by an admin, without a code (U15, "Extend Premium").
 * The best of these and the household's code grants is the entitlement's grant input. Always
 * ends on a date. Replacing one revokes the earlier one.
 */
export const adminGrant = sqliteTable(
  "admin_grant",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** "individual" or "household". */
    tier: text("tier").notNull(),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
    endsAt: integer("ends_at", { mode: "timestamp_ms" }).notNull(),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("admin_grant_household_idx").on(table.householdId)],
);

/**
 * A finding on an account an admin marked handled (U15), so it leaves Needs attention. It comes
 * back when the finding's fingerprint (its newest record) changes.
 */
export const adminHandled = sqliteTable(
  "admin_handled",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** shared/accountFindings.ts, FindingKey. */
    finding: text("finding").notNull(),
    fingerprint: text("fingerprint").notNull(),
    adminUserId: text("admin_user_id").references(() => user.id, { onDelete: "set null" }),
    note: text("note"),
    handledAt: integer("handled_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.finding] })],
);

/**
 * The record of what Fennl can't read (U28, owner's choice 7 of part 2; shared/readingRecord.ts):
 * the words the editor underlines with up to three words either side, the same with numbers as N,
 * why, which list, the app release that read it, the day (UTC) and how many times (each device at
 * most once a day). Never who wrote it, their household, the recipe or the device. Removed a year
 * after its day by the hourly job.
 */
export const readingGap = sqliteTable(
  "reading_gap",
  {
    /** "2026-11-30", in UTC. */
    day: text("day").notNull(),
    /** At most 60 characters. */
    wording: text("wording").notNull(),
    /** The wording with every number as N, in small letters (gapPattern). */
    pattern: text("pattern").notNull(),
    /** shared/readingGaps.ts, GapReason. */
    reason: text("reason").notNull(),
    /** "ingredients" or "directions". */
    list: text("list").notNull(),
    /** The app's release (a short commit id, or "dev"). */
    release: text("release").notNull(),
    count: integer("count").notNull().default(1),
  },
  (table) => [
    primaryKey({
      columns: [table.day, table.wording, table.reason, table.list, table.release],
    }),
    index("reading_gap_pattern_idx").on(table.pattern, table.day),
    index("reading_gap_day_idx").on(table.day),
  ],
);

/**
 * A way of writing an admin marked fixed (U28): when, and the release live then. "Back after a
 * fix" when it's seen again on a later day from a release that hadn't sent it before. Removed by
 * the hourly job once none of its records are left.
 */
export const readingGapFixed = sqliteTable("reading_gap_fixed", {
  pattern: text("pattern").primaryKey(),
  fixedAt: integer("fixed_at", { mode: "timestamp_ms" }).notNull(),
  adminUserId: text("admin_user_id").references(() => user.id, { onDelete: "set null" }),
  /** The release live when it was marked. */
  release: text("release").notNull(),
});

/**
 * Sharper photos for recipes imported from Paprika (U44): a recipe whose cover is Paprika's small
 * copy, and the address of the photo the recipe's site showed (Paprika's `image_url`) with the
 * recipe page's (`source_url`). The app fetches the photo through Fennl's server and puts it in
 * the cover's place when it's bigger and the same picture (worker/sharperPhotos/). Not synced: Fennl's
 * own bookkeeping. One row per recipe; removed with the recipe's owner and when the recipe is
 * deleted for good.
 */
export const sharperPhoto = sqliteTable(
  "sharper_photo",
  {
    recipeId: text("recipe_id").primaryKey(),
    /** The recipe's owner: whose switch decides, and whose photo it becomes. */
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The photo it would replace: the cover as imported. */
    imageHash: text("image_hash").notNull(),
    /** The photo's web address, as Paprika kept it. */
    photoUrl: text("photo_url").notNull(),
    /** The recipe page's address, to find its photo now when the photo's address is gone. */
    pageUrl: text("page_url"),
    /** SharperPhotoState (shared/sharperPhotos.ts). */
    state: text("state").notNull(),
    /** Why it's in its state (SharperPhotoDetail), for the admin console and part 2. */
    detail: text("detail"),
    /** The address the photo was found at on the recipe page, when the page gave one. */
    foundUrl: text("found_url"),
    tries: integer("tries").notNull().default(0),
    /** Not tried again before this. */
    nextTryAt: integer("next_try_at", { mode: "timestamp_ms" }).notNull(),
    /** Being fetched by a device until this, so two devices don't fetch the same one. */
    claimedUntil: integer("claimed_until", { mode: "timestamp_ms" }),
    /**
     * When the Chrome extension handed over the photo a site refused Fennl's server (U44 part 2),
     * kept in R2 as `sharper/<recipe_id>` until a device is done with it.
     */
    heldAt: integer("held_at", { mode: "timestamp_ms" }),
    /** Times the extension was given it to fetch. */
    browserTries: integer("browser_tries").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("sharper_photo_owner_idx").on(table.ownerUserId, table.state, table.nextTryAt)],
);

/**
 * Files a person sent Fennl because it couldn't read them (U55, owner's choices 2026-12-08), to add
 * new formats: kept in R2 (`IMAGES`, `shared-files/<user>/<id>`) until the owner deletes them in
 * the admin console (Records › Shared files), with no time limit. "Added to Fennl" emails the
 * person once their app's files import. Not synced, never shown to a partner; removed with the
 * person's account.
 */
export const sharedFile = sqliteTable(
  "shared_file",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    /** The browser's type for it, if it gave one. */
    contentType: text("content_type"),
    bytes: integer("bytes").notNull(),
    /** What Fennl took it for: an UnreadableReason (shared/importKinds.ts), or "unread". */
    reason: text("reason").notNull(),
    /** The app that made it, as the person said (optional). */
    appName: text("app_name"),
    r2Key: text("r2_key").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    /** When an admin marked it Added to Fennl (and the person was emailed). */
    addedAt: integer("added_at", { mode: "timestamp_ms" }),
    addedBy: text("added_by").references(() => user.id, { onDelete: "set null" }),
  },
  (table) => [index("shared_file_created_idx").on(table.createdAt)],
);

/**
 * A family: a shared household of up to `max_members` people who see one recipe box (G1, owner's
 * choices 2026-12-09). The household itself is a Better Auth organization with members; this row
 * says who started it (and invites and removes people) and whose Family Premium it uses. The
 * Premium stays with the family when it's handed to someone else, so `premium_household_id` never
 * changes after it's made.
 */
export const family = sqliteTable(
  "family",
  {
    householdId: text("household_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Who looks after it now: invites and removes people (and pays, once billing exists). */
    starterUserId: text("starter_user_id").references(() => user.id, { onDelete: "set null" }),
    /** The personal household whose Family Premium (a code or an admin grant) the family uses. */
    premiumHouseholdId: text("premium_household_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("family_starter_idx").on(table.starterUserId)],
);

/**
 * An invitation to join a family (G1): sent by email with a Join link, or copied and texted. Only
 * a hash of the link's secret is kept. A link works once and for 7 days (FAMILY_RULES); cancelled
 * ones stop working and send nothing.
 */
export const familyInvite = sqliteTable(
  "family_invite",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    invitedBy: text("invited_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Lowercased; empty for a link made only to copy. */
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    acceptedAt: integer("accepted_at", { mode: "timestamp_ms" }),
    acceptedBy: text("accepted_by").references(() => user.id, { onDelete: "set null" }),
    cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("family_invite_token_idx").on(table.tokenHash),
    index("family_invite_household_idx").on(table.householdId),
  ],
);

/**
 * A nightly copy of one person's recipes (H3, owner's choices 2026-12-09; worker/backups/): their
 * recipes, categories, links, stars, hearts, notes, made-it days, photo rows and drafts, as
 * gzipped lines of JSON in the BACKUPS bucket at r2_key. Taken only on a night the account
 * changed (fingerprint); kept by keptCopies (shared/backups.ts). No foreign key: removed with
 * their stored copy by the hourly job once the account is gone.
 */
export const accountBackup = sqliteTable(
  "account_backup",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    takenAt: integer("taken_at", { mode: "timestamp_ms" }).notNull(),
    r2Key: text("r2_key").notNull(),
    /** The stored (compressed) size. */
    bytes: integer("bytes").notNull(),
    /** The account's newest change and how many records it had, to skip unchanged nights. */
    fingerprint: text("fingerprint").notNull(),
    /** JSON: records in the copy by table, { "recipe": 812, ... }. */
    counts: text("counts").notNull(),
    /** Read back and found whole, right after it was written. */
    verifiedAt: integer("verified_at", { mode: "timestamp_ms" }),
    /** Last read back by the monthly check. */
    checkedAt: integer("checked_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("account_backup_user_idx").on(table.userId, table.takenAt)],
);

/**
 * Problems (H4, owner's choices 2026-12-09; worker/problems/, shared/problems.ts): one row per
 * kind of error or warning, for the admin console's Records › Problems. `fingerprint` is the kind
 * (its source, words and place). Counted by day in problem_day and by person in problem_person,
 * both kept 90 days; a kind not seen for 90 days is removed by the hourly job.
 */
export const problem = sqliteTable(
  "problem",
  {
    fingerprint: text("fingerprint").primaryKey(),
    /** ProblemSource: server, browser, housekeeping, import, ai, email, limits. */
    source: text("source").notNull(),
    title: text("title").notNull(),
    /** Where: the server's route, the app's page, or the job's task. */
    place: text("place"),
    /** The release it was first seen on. */
    release: text("release"),
    /** The latest error's words and stack, at most 2,000 characters. */
    detail: text("detail"),
    firstSeenAt: integer("first_seen_at").notNull(),
    lastSeenAt: integer("last_seen_at").notNull(),
    count: integer("count").notNull(),
    /** The current hour's count, for a burst. */
    hourStart: integer("hour_start").notNull(),
    hourCount: integer("hour_count").notNull(),
    /** When it was first seen, or came back (after a quiet day, or after being marked fixed). */
    openedAt: integer("opened_at").notNull(),
    /** When an admin last opened it. */
    seenAt: integer("seen_at"),
    fixedAt: integer("fixed_at"),
    fixedBy: text("fixed_by"),
    emailedAt: integer("emailed_at"),
    /** An email waiting to go: "new", "back", "burst" or "still". */
    emailDue: text("email_due"),
  },
  (table) => [index("problem_last_seen_idx").on(table.lastSeenAt)],
);

/** How many times each kind of problem happened each day (UTC). */
export const problemDay = sqliteTable(
  "problem_day",
  {
    fingerprint: text("fingerprint").notNull(),
    day: text("day").notNull(),
    count: integer("count").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.fingerprint, table.day] }),
    index("problem_day_day_idx").on(table.day),
  ],
);

/** Who met each kind of problem (for support), the most recent kept. No foreign key. */
export const problemPerson = sqliteTable(
  "problem_person",
  {
    fingerprint: text("fingerprint").notNull(),
    userId: text("user_id").notNull(),
    lastSeenAt: integer("last_seen_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.fingerprint, table.userId] }),
    index("problem_person_seen_idx").on(table.lastSeenAt),
  ],
);

/**
 * Usage (H4, owner's choices 2026-12-09; worker/usage/, shared/usage.ts): each day's totals,
 * never who, saved by the hourly job once a day is over. Kept with no end.
 */
/**
 * The database's size once a day (owner's request 2026-12-18, Records › Problems): the whole, its
 * parts by group (`shared/databaseSize.ts`) and the largest accounts, for growth and a forecast.
 * One small row a day, kept with no end.
 */
export const databaseDay = sqliteTable("database_day", {
  /** The day measured (UTC), "2026-12-18". */
  day: text("day").primaryKey(),
  bytes: integer("bytes").notNull(),
  /** Bytes by group, JSON. */
  parts: text("parts").notNull(),
  /** The largest accounts, JSON: `LargeAccount[]`. */
  largest: text("largest").notNull(),
  /** Version history near its limit (U66), JSON: `HistoryWatch`; null on days before it. */
  history: text("history"),
  createdAt: integer("created_at").notNull(),
});

export const usageDay = sqliteTable("usage_day", {
  /** The day (UTC), "2026-12-09". */
  day: text("day").primaryKey(),
  /** People who used Fennl that day. */
  people: integer("people").notNull(),
  /** People in the 7 and 30 days up to its end. */
  week: integer("week").notNull(),
  month: integer("month").notNull(),
  createdAt: integer("created_at").notNull(),
});

/** How many times each feature was used each day (UTC), as the app reports, never who. */
export const usageFeature = sqliteTable(
  "usage_feature",
  {
    day: text("day").notNull(),
    feature: text("feature").notNull(),
    count: integer("count").notNull(),
  },
  (table) => [primaryKey({ columns: [table.day, table.feature] })],
);

/**
 * Photos an admin removed for breaking the rules (H2 part 3, `worker/admin/safetyRoutes.ts`): the
 * same photo (by its SHA-256) can't be uploaded again by anyone. No foreign keys: it outlives the
 * account it came from.
 */
export const blockedImage = sqliteTable("blocked_image", {
  hash: text("hash").primaryKey(),
  adminUserId: text("admin_user_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

/**
 * People who asked for a beta invite on the front page's Join the beta (U57, worker/site/): only
 * the address, kept until an admin removes it. No foreign keys: it isn't an account.
 */
export const inviteRequest = sqliteTable(
  "invite_request",
  {
    id: text("id").primaryKey(),
    /** Lower case, checked as Better Auth checks addresses (shared/email.ts). */
    email: text("email").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    /** When an admin marked it invited, or an invite was sent from the console, or null. */
    invitedAt: integer("invited_at", { mode: "timestamp_ms" }),
    note: text("note"),
    /**
     * When the person used the link in "Confirm your address" (migration 0062), or null: only
     * confirmed addresses are offered invites, and the hourly job removes the rest after 7 days.
     */
    confirmedAt: integer("confirmed_at", { mode: "timestamp_ms" }),
    /** The SHA-256 of the newest confirm link's secret, until it's used. */
    confirmTokenHash: text("confirm_token_hash"),
    /** When the newest confirm email went (one every 10 minutes at most; links last 7 days). */
    confirmSentAt: integer("confirm_sent_at", { mode: "timestamp_ms" }),
    /** The code sent in the invite email from the console, or null (no foreign key: codes stay). */
    inviteCodeId: text("invite_code_id"),
  },
  (table) => [index("invite_request_confirm_token").on(table.confirmTokenHash)],
);
