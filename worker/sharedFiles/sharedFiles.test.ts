import { env } from "cloudflare:test";
import { desc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SharedFileView } from "../../shared/sharedFiles";
import { database } from "../db/client";
import { adminAuditLog, rateLimit, session, sharedFile, user } from "../db/schema";
import { devOutbox } from "../email/outbox";
import { setUpDatabase, signUpConfirmed, type Visitor } from "../test/visitor";

// Files people send Fennl because it can't read them (U55 part 1).

const db = () => database(env.DB);
let counter = 0;
const email = (label: string) => `${label}-${++counter}@example.com`;

let admin: Visitor;
let adminId: string;
let cook: Visitor;
let cookId: string;
let cookEmail: string;

beforeAll(async () => {
  await setUpDatabase();
  admin = await signUpConfirmed(email("admin"), "Brian Admin");
  adminId = (await admin.session())!.user.id;
  await db().update(user).set({ role: "admin" }).where(eq(user.id, adminId));
  cookEmail = email("cook");
  cook = await signUpConfirmed(cookEmail, "Dana Ortiz");
  cookId = (await cook.session())!.user.id;
});

beforeEach(async () => {
  await db().delete(sharedFile);
  await db().delete(rateLimit);
  await db()
    .update(session)
    .set({ authMethod: "passkey", createdAt: new Date(), lastActiveAt: new Date() })
    .where(eq(session.userId, adminId));
});

const bytes = new TextEncoder().encode("{\\rtf1 not really}");

const send = (v: Visitor, query: string, body: Uint8Array = bytes) =>
  v.request(`/api/shared-files?${query}`, { bytes: body });

const lastAction = async () =>
  (await db().select().from(adminAuditLog).orderBy(desc(adminAuditLog.createdAt)).limit(1).get())!;

describe("POST /api/shared-files", () => {
  it("keeps the file privately with what Fennl took it for", async () => {
    const res = await send(cook, "name=Menu%20plan.pages&reason=pages&app=Pages%2013");
    expect(res.status).toBe(201);
    const { id } = await res.json<{ id: string }>();
    const row = (await db().select().from(sharedFile).where(eq(sharedFile.id, id)).get())!;
    expect(row).toMatchObject({
      userId: cookId,
      fileName: "Menu plan.pages",
      reason: "pages",
      appName: "Pages 13",
      bytes: bytes.byteLength,
      r2Key: `shared-files/${cookId}/${id}`,
      addedAt: null,
    });
    const object = await env.IMAGES.get(row.r2Key);
    expect(new Uint8Array(await object!.arrayBuffer())).toEqual(bytes);
  });

  it("turns away what isn't a file Fennl couldn't read", async () => {
    expect((await send(cook, "name=a.xyz&reason=nope")).status).toBe(400);
    expect((await send(cook, "reason=unknown")).status).toBe(400);
    expect((await send(cook, "name=a.xyz&reason=unknown", new Uint8Array())).status).toBe(400);
    expect(await db().select().from(sharedFile).all()).toEqual([]);
  });

  it("takes about 10 a day from a person", async () => {
    for (let i = 0; i < 10; i++) {
      expect((await send(cook, `name=f${i}.xyz&reason=unknown`)).status).toBe(201);
    }
    expect((await send(cook, "name=more.xyz&reason=unknown")).status).toBe(429);
  });
});

describe("Records › Shared files", () => {
  const list = async () =>
    (await (await admin.request("/api/admin/shared-files")).json<{ files: SharedFileView[] }>())
      .files;

  it("lists, downloads (recorded), marks added (emailing the person) and deletes", async () => {
    const { id } = await (
      await send(cook, "name=Old%20recipes.doc&reason=doc")
    ).json<{
      id: string;
    }>();
    expect((await cook.request("/api/admin/shared-files")).status).toBe(403);

    const [listed] = await list();
    expect(listed).toMatchObject({
      id,
      fileName: "Old recipes.doc",
      reason: "doc",
      email: cookEmail,
      name: "Dana Ortiz",
      addedAt: null,
    });

    const download = await admin.request(`/api/admin/shared-files/${id}/download`);
    expect(download.status).toBe(200);
    expect(download.headers.get("content-disposition")).toContain("Old recipes.doc");
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(bytes);
    const downloaded = await lastAction();
    expect(downloaded).toMatchObject({ action: "shared_file.downloaded", targetUserId: cookId });
    // The log names the file by its id only, never its name.
    expect(downloaded.details).not.toContain("Old recipes");

    const before = devOutbox.list(cookEmail).length;
    const added = await admin.request(`/api/admin/shared-files/${id}/added`, { method: "POST" });
    expect(await added.json()).toMatchObject({ emailed: true });
    const mail = devOutbox.list(cookEmail);
    expect(mail.length).toBe(before + 1);
    expect(mail[0]).toMatchObject({
      kind: "file_supported",
      subject: "Fennl can read your file now",
    });
    expect((await lastAction()).action).toBe("shared_file.added");
    expect((await list())[0]?.addedAt).toEqual(expect.any(Number));
    // Only once.
    expect(
      (await admin.request(`/api/admin/shared-files/${id}/added`, { method: "POST" })).status,
    ).toBe(409);

    const removed = await admin.request(`/api/admin/shared-files/${id}`, { method: "DELETE" });
    expect(removed.status).toBe(204);
    expect((await lastAction()).action).toBe("shared_file.deleted");
    expect(await list()).toEqual([]);
    expect(await env.IMAGES.get(`shared-files/${cookId}/${id}`)).toBeNull();
  });
});
