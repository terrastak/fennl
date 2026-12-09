import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { makeCode, signUpConfirmed, useFreshAddress, useOwnAccount } from "./support";

// A family of two for the browser tests (G1): the test's own account starts one with Family
// Premium from a code, and a second person, in their own browser, makes an account and joins
// through the API (the invite and join screens are e2e/family.spec.ts's).

export interface Family {
  /** The second person's browser and page, signed in and in the family. */
  other: BrowserContext;
  sarah: Page;
  /** Each one's email address. */
  emails: { brian: string; sarah: string };
}

/** Makes the test's own account start a family, and "Sarah Lin" join it. */
export async function makeFamily(
  context: BrowserContext,
  browser: Browser,
  baseURL: string,
): Promise<Family> {
  const brian = await useOwnAccount(context, baseURL);
  const code = await makeCode(context.request, {
    tier: "household",
    days: 30,
    allowsSignUp: false,
  });
  const used = await context.request.post("/api/codes/redeem", {
    headers: { origin: baseURL },
    data: { code },
  });
  expect(used.ok()).toBe(true);
  const invite = await context.request.post("/api/family/invites", {
    headers: { origin: baseURL },
    data: {},
  });
  expect(invite.ok(), await invite.text()).toBe(true);
  const { link } = (await invite.json()) as { link: string };
  const token = new URL(link).pathname.split("/").pop() ?? "";

  const other = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  await useFreshAddress(other);
  const sarah = await signUpConfirmed(other, baseURL, "Sarah Lin");
  const joined = await other.request.post("/api/family/join", {
    headers: { origin: baseURL },
    data: { token },
  });
  expect(joined.ok(), await joined.text()).toBe(true);
  return { other, sarah: await other.newPage(), emails: { brian, sarah } };
}
