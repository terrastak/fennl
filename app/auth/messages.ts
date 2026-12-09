import { SIGN_UP_CODE_ERRORS } from "../../shared/codes";

const INVITE_ONLY = "Fennl is invite-only for now: create an account with your invite code.";

/** Turns a Better Auth error into plain English for the person at the keyboard. */
export function authErrorMessage(error: { code?: string | undefined; status?: number } | null) {
  if (!error) return "Something went wrong. Please try again.";
  // H1: 5 wrong passwords for one address in 15 minutes, from anywhere.
  if (error.code === "TOO_MANY_WRONG_PASSWORDS") {
    return "Too many wrong passwords for this email. Wait 15 minutes, or reset your password.";
  }
  if (error.status === 429) return "Too many tries. Please wait a minute, then try again.";
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "That email and password don't match. Check them and try again.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "There's already an account with that email. Sign in instead, or reset your password.";
    case "PASSWORD_TOO_SHORT":
      return "Your password needs at least 8 characters.";
    case "PASSWORD_TOO_LONG":
      return "That password is too long. Please use 128 characters or fewer.";
    case "INVALID_EMAIL":
      return "That doesn't look like an email address.";
    case "INVALID_TOKEN":
      return "That link has expired or was already used. Please ask for a new one.";
    case SIGN_UP_CODE_ERRORS.required:
      return INVITE_ONLY;
    case SIGN_UP_CODE_ERRORS.invalid:
      return "That code can't be used to create an account. Check it, or ask for a new invite.";
    default:
      return "Something went wrong. Please try again.";
  }
}

/** Errors that come back in the address after Google or Apple, or after an email link. */
export function linkErrorMessage(code: string | null): string | null {
  if (!code) return null;
  switch (code) {
    case "account_not_linked":
      return "That email already has a Fennl account. Sign in with your password first, then you can use Google or Apple too.";
    case "access_denied":
      return "Sign-in was cancelled.";
    case SIGN_UP_CODE_ERRORS.required:
      return `There's no Fennl account for that sign-in yet. ${INVITE_ONLY}`;
    case SIGN_UP_CODE_ERRORS.invalid:
      return "That code can't be used to create an account. Check it, or ask for a new invite.";
    case "invalid_token":
    case "INVALID_TOKEN":
    case "token_expired":
      return "That link has expired or was already used.";
    default:
      return "We couldn't sign you in that way. Please try again.";
  }
}
