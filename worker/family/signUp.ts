// A family invite lets someone with no account make one during the invite-only beta (G1, owner's
// choice 2026-12-09). POST /api/sign-up/family-invite checks the link and keeps it in this cookie,
// so it reaches Better Auth's sign-up hook with every way of signing up (as the code cookie does,
// worker/codes/signUp.ts), where it's checked again.

export const FAMILY_INVITE_COOKIE = "fennl_family_invite";
const COOKIE_PATH = "/api/auth";
const MAX_AGE = 30 * 60;

export function familyInviteCookie(token: string, secure: boolean): string {
  return [
    `${FAMILY_INVITE_COOKIE}=${encodeURIComponent(token)}`,
    `Path=${COOKIE_PATH}`,
    `Max-Age=${MAX_AGE}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

export function familyInviteFromCookie(headers: Headers | null | undefined): string | null {
  const cookie = headers?.get("cookie");
  if (!cookie) return null;
  for (const part of cookie.split(/;\s*/)) {
    const [name, ...value] = part.split("=");
    if (name === FAMILY_INVITE_COOKIE) return decodeURIComponent(value.join("="));
  }
  return null;
}
