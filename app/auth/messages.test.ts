import { describe, expect, it } from "vitest";
import { authErrorMessage } from "./messages";

describe("sign-in messages", () => {
  it("say when an address has had too many wrong passwords (H1)", () => {
    expect(authErrorMessage({ code: "TOO_MANY_WRONG_PASSWORDS", status: 429 })).toBe(
      "Too many wrong passwords for this email. Wait 15 minutes, or reset your password.",
    );
    expect(authErrorMessage({ status: 429 })).toBe(
      "Too many tries. Please wait a minute, then try again.",
    );
  });
});
