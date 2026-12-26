import { and, asc, desc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import * as schema from "../../auth-schema";
import { positionAfter } from "./ordering";

export type List = typeof schema.list.$inferSelect;

export const DEFAULT_LIST_NAME = "デフォルト";

export const LIST_NAME_MAX_LENGTH = 200;

export const listNameSchema = z
  .string({ error: "リスト名を入力してください" })
  .trim()
  .min(1, "リスト名を入力してください")
  .max(
    LIST_NAME_MAX_LENGTH,
    `リスト名は${LIST_NAME_MAX_LENGTH}文字以内で入力してください`,
  );

async function lastPosition(
  db: D1Database,
  userId: number,
): Promise<string | null | undefined> {
  const orm = drizzle(db, { schema });
  const [last] = await orm
    .select({ position: schema.list.position })
    .from(schema.list)
    .where(eq(schema.list.userId, userId))
    .orderBy(desc(schema.list.position))
    .limit(1);
  return last?.position;
}

export async function ensureDefaultList(db: D1Database, userId: number) {
  const orm = drizzle(db, { schema });
  const existing = await orm
    .select()
    .from(schema.list)
    .where(and(eq(schema.list.userId, userId), eq(schema.list.isDefault, true)))
    .limit(1);
  if (existing.length > 0) {
    return existing[0];
  }
  try {
    const [created] = await orm
      .insert(schema.list)
      .values({
        userId,
        name: DEFAULT_LIST_NAME,
        isDefault: true,
        position: positionAfter(await lastPosition(db, userId)),
      })
      .returning();
    return created;
  } catch {
    const raced = await orm
      .select()
      .from(schema.list)
      .where(
        and(eq(schema.list.userId, userId), eq(schema.list.isDefault, true)),
      )
      .limit(1);
    if (raced.length > 0) {
      return raced[0];
    }
    throw new Error("ensureDefaultList failed");
  }
}

async function listListsByArchived(
  db: D1Database,
  userId: number,
  archived: boolean | null,
): Promise<List[]> {
  const orm = drizzle(db, { schema });
  return orm
    .select()
    .from(schema.list)
    .where(
      archived === null
        ? eq(schema.list.userId, userId)
        : and(
            eq(schema.list.userId, userId),
            eq(schema.list.isArchived, archived),
          ),
    )
    .orderBy(
      sql`${schema.list.position} IS NULL`,
      asc(schema.list.position),
      asc(schema.list.id),
    );
}

export async function listListsForUser(
  db: D1Database,
  userId: number,
): Promise<List[]> {
  return listListsByArchived(db, userId, false);
}

export async function listArchivedListsForUser(
  db: D1Database,
  userId: number,
): Promise<List[]> {
  return listListsByArchived(db, userId, true);
}

export async function listAllListsForUser(
  db: D1Database,
  userId: number,
): Promise<List[]> {
  return listListsByArchived(db, userId, null);
}

export async function getListForUser(
  db: D1Database,
  listId: number,
  userId: number,
): Promise<List | null> {
  const orm = drizzle(db, { schema });
  const [row] = await orm
    .select()
    .from(schema.list)
    .where(and(eq(schema.list.id, listId), eq(schema.list.userId, userId)))
    .limit(1);
  return row ?? null;
}

export function validateListForm(
  input: unknown,
): { data: { name: string } } | { error: string; nameValue: string } {
  const rawName =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>).name
      : undefined;
  const nameValue = toNameValue(rawName);
  const parsed = listNameSchema.safeParse(rawName);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "リスト名を入力してください",
      nameValue,
    };
  }
  return { data: { name: parsed.data } };
}

function toNameValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    const first = value[0];
    return typeof first === "string" ? first : "";
  }
  return "";
}

export async function createListForUser(
  db: D1Database,
  userId: number,
  name: string,
): Promise<List> {
  const orm = drizzle(db, { schema });
  const [created] = await orm
    .insert(schema.list)
    .values({
      userId,
      name,
      isDefault: false,
      position: positionAfter(await lastPosition(db, userId)),
    })
    .returning();
  return created;
}

export async function renameListForUser(
  db: D1Database,
  listId: number,
  userId: number,
  name: string,
): Promise<List | null> {
  const orm = drizzle(db, { schema });
  const [renamed] = await orm
    .update(schema.list)
    .set({ name })
    .where(
      and(
        eq(schema.list.id, listId),
        eq(schema.list.userId, userId),
        eq(schema.list.isDefault, false),
      ),
    )
    .returning();
  return renamed ?? null;
}

export async function deleteListForUser(
  db: D1Database,
  listId: number,
  userId: number,
): Promise<boolean> {
  const orm = drizzle(db, { schema });
  const deleted = await orm
    .delete(schema.list)
    .where(
      and(
        eq(schema.list.id, listId),
        eq(schema.list.userId, userId),
        eq(schema.list.isDefault, false),
      ),
    )
    .returning({ id: schema.list.id });
  return deleted.length > 0;
}

export async function archiveListForUser(
  db: D1Database,
  listId: number,
  userId: number,
): Promise<List | null> {
  const orm = drizzle(db, { schema });
  const [archived] = await orm
    .update(schema.list)
    .set({ isArchived: true })
    .where(
      and(
        eq(schema.list.id, listId),
        eq(schema.list.userId, userId),
        eq(schema.list.isDefault, false),
        eq(schema.list.isArchived, false),
      ),
    )
    .returning();
  return archived ?? null;
}

export async function unarchiveListForUser(
  db: D1Database,
  listId: number,
  userId: number,
): Promise<List | null> {
  const orm = drizzle(db, { schema });
  const [unarchived] = await orm
    .update(schema.list)
    .set({ isArchived: false })
    .where(
      and(
        eq(schema.list.id, listId),
        eq(schema.list.userId, userId),
        eq(schema.list.isDefault, false),
        eq(schema.list.isArchived, true),
      ),
    )
    .returning();
  return unarchived ?? null;
}
