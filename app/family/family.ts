import { useCallback, useEffect, useState } from "react";
import type { FamilyView, JoinPreview } from "../../shared/family";
import { useAppSession } from "../auth/offlineSession";

// Families (G1, owner's choices 2026-12-09): what Settings › Family shows, kept on the device so
// the Settings list knows at once whether it has a Family tab (pages don't jump, U29).

const KEY = (userId: string) => `fennl:family:${userId}`;

function remembered(userId: string | undefined): FamilyView | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(KEY(userId));
    return raw ? (JSON.parse(raw) as FamilyView) : null;
  } catch {
    return null;
  }
}

function remember(userId: string, view: FamilyView) {
  try {
    localStorage.setItem(KEY(userId), JSON.stringify(view));
  } catch {
    // Private window or blocked storage: it's fetched again next time.
  }
}

export async function fetchFamily(): Promise<FamilyView | null> {
  const res = await fetch("/api/family").catch(() => null);
  return res?.ok ? ((await res.json()) as FamilyView) : null;
}

let refreshedFor: string | null = null;

/**
 * Brings the device's copy up to date once per app start, so Settings already knows whether it
 * has a Family tab when it's opened and its list never shifts (U29).
 */
export function refreshFamilyCache(userId: string) {
  if (refreshedFor === userId) return;
  refreshedFor = userId;
  void fetchFamily().then((fresh) => {
    if (fresh) remember(userId, fresh);
  });
}

/** The person's family, from the device at once and then from the account. */
export function useFamily(): { view: FamilyView | null; reload: () => Promise<void> } {
  const userId = useAppSession().data?.user.id;
  const [view, setView] = useState<FamilyView | null>(() => remembered(userId));
  const reload = useCallback(async () => {
    if (!userId) return;
    const fresh = await fetchFamily();
    if (fresh) {
      remember(userId, fresh);
      setView(fresh);
    }
  }, [userId]);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void fetchFamily().then((fresh) => {
      if (cancelled || !fresh) return;
      remember(userId, fresh);
      setView(fresh);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);
  return { view, reload };
}

export type InviteAnswer =
  { ok: true; link: string; emailed: boolean } | { ok: false; problem: string };

async function answer(res: Response | null): Promise<InviteAnswer> {
  if (res?.ok) return { ok: true, ...((await res.json()) as { link: string; emailed: boolean }) };
  const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
  return { ok: false, problem: body?.error ?? (res ? "failed" : "offline") };
}

/** "Send invite" with an address, or a link to copy without one. */
export async function sendInvite(email: string): Promise<InviteAnswer> {
  const res = await fetch("/api/family/invites", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(email ? { email } : {}),
  }).catch(() => null);
  return answer(res);
}

export async function renewInvite(id: string): Promise<InviteAnswer> {
  const res = await fetch(`/api/family/invites/${encodeURIComponent(id)}/renew`, {
    method: "POST",
  }).catch(() => null);
  return answer(res);
}

export async function cancelInvite(id: string): Promise<boolean> {
  const res = await fetch(`/api/family/invites/${encodeURIComponent(id)}/cancel`, {
    method: "POST",
  }).catch(() => null);
  return Boolean(res?.ok);
}

export async function previewJoin(token: string): Promise<JoinPreview | null> {
  const res = await fetch(`/api/family/join/${encodeURIComponent(token)}`).catch(() => null);
  return res?.ok ? ((await res.json()) as JoinPreview) : null;
}

export async function joinFamily(
  token: string,
): Promise<{ ok: true } | { ok: false; problem: string }> {
  const res = await fetch("/api/family/join", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
  }).catch(() => null);
  if (res?.ok) return { ok: true };
  const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
  return { ok: false, problem: body?.error ?? (res ? "failed" : "offline") };
}

// A join link opened before signing in: kept on the device so the person comes back to it once
// they've made an account or signed in (an email link, or Google and Apple, can't carry it).
const PENDING = "fennl:pending-join";

export function rememberPendingJoin(token: string) {
  try {
    sessionStorage.setItem(PENDING, token);
    localStorage.setItem(PENDING, token);
  } catch {
    // Nothing kept: they open the link again.
  }
}

export function pendingJoin(): string | null {
  try {
    return localStorage.getItem(PENDING);
  } catch {
    return null;
  }
}

export function forgetPendingJoin() {
  try {
    sessionStorage.removeItem(PENDING);
    localStorage.removeItem(PENDING);
  } catch {
    // Nothing to forget.
  }
}

/** Plain words for what went wrong with an invite or a join link. */
export function familyProblemText(problem: string): string {
  switch (problem) {
    case "family_full":
      return "The family is full.";
    case "invalid_email":
      return "That doesn't look like an email address.";
    case "rate_limited":
      return "That's a lot of invites for one day. Try again tomorrow.";
    case "expired":
      return "This invite has run out. Ask for a new one.";
    case "cancelled":
    case "not_found":
      return "This invite is no longer valid. Ask for a new one.";
    case "used":
      return "This invite has already been used. Ask for a new one.";
    case "already_in_family":
      return "You're already in a family. Leave it first to join another.";
    case "already_member":
      return "You're already in this family.";
    case "offline":
      return "Fennl couldn't reach your account. Check your connection and try again.";
    default:
      return "That didn't work. Try again.";
  }
}

/** Leaving, removing, handing over or ending (G1 part 4): true when done, else the problem. */
async function change(path: string, body: object = {}): Promise<true | string> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (res?.ok) return true;
  const answer = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
  return answer?.error ?? (res ? "failed" : "offline");
}

export const leaveFamily = () => change("/api/family/leave");
export const removeFromFamily = (userId: string) =>
  change(`/api/family/members/${encodeURIComponent(userId)}/remove`);
export const handFamilyOver = (to: string, leave: boolean) =>
  change("/api/family/hand-over", { to, leave });
export const endFamily = () => change("/api/family/end");

/** Plain words for why one of those didn't happen. */
export function familyChangeText(problem: string): string {
  switch (problem) {
    case "rate_limited":
      return "That's a lot of changes for one hour. Try again later.";
    case "offline":
      return "Fennl couldn't reach your account. Check your connection and try again.";
    case "not_in_family":
    case "not_a_member":
    case "not_starter":
      return "The family has changed since this page opened. Reload it and try again.";
    default:
      return "That didn't work. Try again.";
  }
}
