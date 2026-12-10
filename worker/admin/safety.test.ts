import { env } from "cloudflare:test";
import { desc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AccountDetail, AdminPhoto } from "../../shared/adminAccounts";
import { database } from "../db/client";
import { adminAuditLog, blockedImage, image, session, user } from "../db/schema";
import { devOutbox } from "../email/outbox";
import { setUpDatabase, signUpConfirmed, type Visitor } from "../test/visitor";

// The admin console's safety tools (H2 part 3, owner's choices 2026-12-10): suspending an
// account (only downloading recipes, unless illegal content; both boxes unticked unless the admin ticks them), lifting it,
// deleting on request, and an account's photos with Remove photo.

const db = () => database(env.DB);
let counter = 0;
const email = (label: string) => `${label}-${++counter}@example.com`;

let admin: Visitor;
let adminId: string;

async function freshAdmin(at = new Date()) {
  await db()
    .update(session)
    .set({ authMethod: "passkey", createdAt: at, lastActiveAt: new Date() })
    .where(eq(session.userId, adminId));
}

beforeAll(async () => {
  await setUpDatabase();
  admin = await signUpConfirmed(email("admin"), "Brian Admin");
  adminId = (await admin.session())!.user.id;
  await db().update(user).set({ role: "admin" }).where(eq(user.id, adminId));
});

beforeEach(async () => {
  await freshAdmin();
});

const call = async <T = unknown>(path: string, body?: unknown, method = "POST") => {
  const res = await admin.request(path, { method, ...(body === undefined ? {} : { body }) });
  return { status: res.status, body: (await res.json()) as T };
};

const audit = (action: string) =>
  db()
    .select()
    .from(adminAuditLog)
    .where(eq(adminAuditLog.action, action))
    .orderBy(desc(adminAuditLog.createdAt))
    .all();

async function person(label = "dana") {
  const address = email(label);
  const v = await signUpConfirmed(address, "Dana Ortiz");
  return { v, address, userId: (await v.session())!.user.id };
}

describe("suspending an account", () => {
  it("needs the passkey and a reason; illegal content ticked: nothing but signing in, and an email", async () => {
    const { v, address, userId } = await person();
    await freshAdmin(new Date(Date.now() - 10 * 60_000));
    expect(
      (await call(`/api/admin/accounts/${userId}/suspend`, { reason: "Reported photos" })).body,
    ).toEqual({ error: "passkey_reconfirm" });
    await freshAdmin();
    expect((await call(`/api/admin/accounts/${userId}/suspend`, {})).body).toEqual({
      error: "reason_required",
    });
    const res = await call<AccountDetail>(`/api/admin/accounts/${userId}/suspend`, {
      reason: "Reported photos",
      message: "Photos that break the terms were found in your account.",
      illegal: true,
      email: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.suspension).toMatchObject({ blocksExport: true });
    expect((await audit("account.suspended"))[0]).toMatchObject({ targetUserId: userId });
    // Signed in, but every route is refused, downloading included.
    expect(await (await v.request("/api/household")).json()).toEqual({ error: "suspended" });
    expect((await v.request("/api/export")).status).toBe(403);
    const sent = devOutbox.list(address)[0]!;
    expect(sent.subject).toBe("Your Fennl account has been suspended");
    expect(sent.text).toContain("can't be downloaded while the account is suspended");

    // Lifted: back to normal.
    expect(
      (
        await call<AccountDetail>(`/api/admin/accounts/${userId}/unsuspend`, {
          reason: "Reviewed: a mistake",
        })
      ).body.suspension,
    ).toBeNull();
    expect((await v.request("/api/household")).status).toBe(200);
  });

  it("unticked (the default), downloading still works and no email is sent", async () => {
    const { v, address, userId } = await person("eli");
    const before = devOutbox.list(address).length;
    const res = await call(`/api/admin/accounts/${userId}/suspend`, {
      reason: "Sending spam",
    });
    expect(res.body).toMatchObject({ suspension: { blocksExport: false } });
    expect((await v.request("/api/household")).status).toBe(403);
    expect((await v.request("/api/export")).status).toBe(200);
    expect(devOutbox.list(address).length).toBe(before);
  });

  it("deletes on request with the same 7-day wait and email", async () => {
    const { v, address, userId } = await person("fay");
    const res = await call<AccountDetail>(`/api/admin/accounts/${userId}/delete`, {
      reason: "Asked by email",
    });
    expect(res.status).toBe(200);
    expect(res.body.deleteAfter).not.toBeNull();
    expect((await v.request("/api/household")).status).toBe(401);
    expect(devOutbox.list(address)[0]!.subject).toBe("Your Fennl account will be deleted");
  });
});

describe("an account's photos", () => {
  it("lists them (recorded), serves them, and Remove photo deletes it and blocks it for good", async () => {
    const { userId } = await person("gus");
    const hash = "a".repeat(64);
    await env.IMAGES.put(`${userId}/${hash}`, "photo bytes", {
      httpMetadata: { contentType: "image/webp" },
    });
    await db().insert(image).values({
      ownerUserId: userId,
      hash,
      bytes: 11,
      contentType: "image/webp",
      createdAt: new Date(),
    });
    const list = await call<{ photos: AdminPhoto[] }>(
      `/api/admin/accounts/${userId}/photos`,
      undefined,
      "GET",
    );
    expect(list.body.photos.map((p) => p.hash)).toEqual([hash]);
    expect((await audit("photos.viewed"))[0]).toMatchObject({ targetUserId: userId });
    const served = await admin.request(`/api/admin/accounts/${userId}/photos/${hash}`);
    expect(served.status).toBe(200);
    expect(await served.text()).toBe("photo bytes");

    const removed = await call(`/api/admin/accounts/${userId}/photos/${hash}/remove`, {
      reason: "Illegal image",
    });
    expect(removed.body).toEqual({ removed: true, recipes: 0 });
    expect(await env.IMAGES.get(`${userId}/${hash}`)).toBeNull();
    expect(
      await db().select().from(blockedImage).where(eq(blockedImage.hash, hash)).get(),
    ).toBeTruthy();
    const after = await call<{ photos: AdminPhoto[] }>(
      `/api/admin/accounts/${userId}/photos`,
      undefined,
      "GET",
    );
    expect(after.body.photos).toEqual([]);
  });
});
