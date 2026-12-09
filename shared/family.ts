/**
 * Families (G1, owner's choices 2026-12-09, spec.md G1): up to `max_members` people sharing one
 * recipe box. Shared by the Worker and the app.
 */

export const FAMILY_RULES = {
  /** An invite link works once and for this long (owner's choice 2026-12-09). */
  inviteDays: 7,
  /** Invites a starter may send in a day (a sanity cap, not a plan limit). */
  invitesPerDay: 20,
} as const;

export interface FamilyMember {
  userId: string;
  name: string;
  isYou: boolean;
  /** Started the family, or was handed it: invites and removes people. */
  isStarter: boolean;
  /** When they joined (the starter: when the family was made). */
  joinedAt: number;
  /** How many recipes they added (not in Trash): what goes with them if they leave. */
  recipes: number;
}

export interface FamilyInvite {
  id: string;
  /** Empty for a link made only to copy. */
  email: string;
  createdAt: number;
  expiresAt: number;
}

export interface FamilyView {
  /** Null while the person isn't in a family. */
  family: {
    members: FamilyMember[];
    /** Waiting invites; only the starter sees them. */
    invites: FamilyInvite[];
    maxMembers: number | null;
    /**
     * The person's own Premium, waiting while they're in the family and theirs again if they
     * leave (G1 choice 6): null with none; `until` null when it has no end date.
     */
    ownPremium: { until: number | null } | null;
  } | null;
  /** Can start one: Family Premium in their own household, and not in a family. */
  canStart: boolean;
}

/** Settings shows its Family tab only to those who can use it (owner's choice 2026-12-09). */
export function showsFamilyTab(view: FamilyView | null): boolean {
  return Boolean(view && (view.family || view.canStart));
}

/** What a join link says before anyone signs in. */
export type JoinState = "valid" | "expired" | "cancelled" | "used" | "not_found";

export interface JoinPreview {
  state: JoinState;
  /** Who invited them (valid, expired and cancelled links). */
  inviterName?: string;
  /** Everyone in the family now, the inviter first (valid links). */
  memberNames?: string[];
}

export type JoinProblem =
  JoinState | "already_in_family" | "family_full" | "already_member" | "not_allowed";

export type InviteProblem =
  "not_starter" | "cant_start" | "family_full" | "invalid_email" | "rate_limited";

/** Why leaving, removing, handing over or ending didn't happen (G1 part 4). */
export type FamilyChangeProblem =
  | "not_in_family"
  | "not_starter"
  /** The starter hands the family over or ends it instead (G1 choice 10). */
  | "starter_cant_leave"
  | "not_a_member"
  | "rate_limited"
  | "not_while_impersonating";
