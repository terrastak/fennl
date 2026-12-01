import { sql } from "drizzle-orm";
import { planKey, type Entitlements } from "../../shared/entitlements";
import type { MemberPhotos, PhotoUsage, Usage } from "../../shared/limits";
import type { Database } from "../db/client";

// A household's recipe usage (phase C11): recipes not in Trash, and the bytes of recipe text,
// Trash included. Recipes are owned per person and a household shares them (CLAUDE.md, "Recipe
// ownership in households"), so it's everything its members own. Read from one index
// (recipe_owner_usage_idx), so it stays quick however many recipes there are.

export interface UsageCounts {
  recipes: number;
  textBytes: number;
}

export async function householdUsage(db: Database, householdId: string): Promise<UsageCounts> {
  const row = await db.get<{ recipes: number | null; textBytes: number | null }>(sql`
    select sum(case when deleted_at is null then 1 else 0 end) as recipes,
      sum(text_bytes) as textBytes
    from recipe
    where owner_user_id in (select user_id from member where organization_id = ${householdId})`);
  return { recipes: row?.recipes ?? 0, textBytes: row?.textBytes ?? 0 };
}

/**
 * Each member's photos (phase D3), from the same index as the quota check
 * (image_owner_usage_idx), with the end of their photo grace period if one is under way.
 */
export async function householdPhotos(db: Database, householdId: string): Promise<MemberPhotos[]> {
  const rows = await db.all<MemberPhotos>(sql`
    select m.user_id as userId, u.name as name,
      coalesce((select sum(bytes) from image i
        where i.owner_user_id = m.user_id and i.deleted_at is null), 0) as bytes,
      (select count(*) from image i
        where i.owner_user_id = m.user_id and i.deleted_at is null) as count,
      (select delete_after from photo_grace g
        where g.user_id = m.user_id and g.ended_at is null) as deleteAfter
    from member m join user u on u.id = m.user_id
    where m.organization_id = ${householdId}
    order by m.created_at, m.user_id`);
  return rows;
}

/** householdUsage for many households at once, in one query (the admin console, U15). */
export async function manyHouseholdsUsage(
  db: Database,
  householdIds: string[],
): Promise<Map<string, UsageCounts>> {
  const answer = new Map<string, UsageCounts>(
    householdIds.map((id) => [id, { recipes: 0, textBytes: 0 }]),
  );
  if (householdIds.length === 0) return answer;
  const ids = JSON.stringify([...new Set(householdIds)]);
  const rows = await db.all<{
    householdId: string;
    recipes: number | null;
    textBytes: number | null;
  }>(sql`
    select m.organization_id as householdId,
      sum(case when r.deleted_at is null then 1 else 0 end) as recipes,
      sum(r.text_bytes) as textBytes
    from member m join recipe r on r.owner_user_id = m.user_id
    where m.organization_id in (select value from json_each(${ids}))
    group by m.organization_id`);
  for (const row of rows) {
    answer.set(row.householdId, { recipes: row.recipes ?? 0, textBytes: row.textBytes ?? 0 });
  }
  return answer;
}

/** householdPhotos for many households at once, in one query (the admin console, U15). */
export async function manyHouseholdsPhotos(
  db: Database,
  householdIds: string[],
): Promise<Map<string, MemberPhotos[]>> {
  const answer = new Map<string, MemberPhotos[]>(householdIds.map((id) => [id, []]));
  if (householdIds.length === 0) return answer;
  const ids = JSON.stringify([...new Set(householdIds)]);
  const rows = await db.all<MemberPhotos & { householdId: string }>(sql`
    select m.organization_id as householdId, m.user_id as userId, u.name as name,
      coalesce((select sum(bytes) from image i
        where i.owner_user_id = m.user_id and i.deleted_at is null), 0) as bytes,
      (select count(*) from image i
        where i.owner_user_id = m.user_id and i.deleted_at is null) as count,
      (select delete_after from photo_grace g
        where g.user_id = m.user_id and g.ended_at is null) as deleteAfter
    from member m join user u on u.id = m.user_id
    where m.organization_id in (select value from json_each(${ids}))
    order by m.created_at, m.user_id`);
  for (const { householdId, ...photos } of rows) answer.get(householdId)?.push(photos);
  return answer;
}

/** Usage with the limits that apply to it, and the household's photos when given. */
export function usageWithLimits(
  counts: UsageCounts,
  plan: Entitlements,
  members?: MemberPhotos[],
): Usage {
  const usage: Usage = {
    ...counts,
    maxRecipes: plan.max_recipes,
    maxTextBytes: plan.max_text_bytes,
    maxRecipeBytes: plan.max_recipe_bytes,
    plan: planKey(plan),
  };
  if (!members) return usage;
  const photos: PhotoUsage = {
    enabled: plan.images_enabled,
    bytes: members.reduce((sum, m) => sum + m.bytes, 0),
    count: members.reduce((sum, m) => sum + m.count, 0),
    maxBytes: plan.image_quota_bytes,
    maxCount: plan.image_quota_count,
    // A plan with photos never says they'll be deleted, even before the hourly check has ended
    // a grace period left from before (the check deletes nothing a plan allows).
    members: plan.images_enabled ? members.map((m) => ({ ...m, deleteAfter: null })) : members,
  };
  return { ...usage, photos };
}
