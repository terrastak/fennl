import type { AccountDetail } from "../../shared/adminAccounts";
import { adminRequest } from "./api";

// An account's detail as a tool's answer gives it, or fetched again (the account page's tools).

/** The account detail a tool answered with, if it did. */
export function detailFrom(body: unknown): AccountDetail | null {
  if (!body || typeof body !== "object") return null;
  if ("id" in body && "email" in body) return body as AccountDetail;
  const inner = (body as { detail?: unknown }).detail;
  return inner && typeof inner === "object" && "id" in inner ? (inner as AccountDetail) : null;
}

/** The account detail, fetched again. */
export async function reloadDetail(id: string): Promise<AccountDetail | null> {
  const result = await adminRequest<AccountDetail>(`/api/admin/accounts/${encodeURIComponent(id)}`);
  return result.ok ? (result.body as AccountDetail) : null;
}
