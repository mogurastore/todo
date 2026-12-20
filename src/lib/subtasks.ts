import { and, asc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import * as schema from "../../auth-schema";
import { positionBefore } from "./ordering";
import { parseCheckbox, parseNumericId, toStringList } from "./request";

export const SUBTASK_TITLE_MAX_LENGTH = 200;

export type Subtask = typeof schema.subtask.$inferSelect;

export const subtaskTitleSchema = z
  .string({ error: "タイトルを入力してください" })
  .trim()
  .min(1, "タイトルを入力してください")
  .max(
    SUBTASK_TITLE_MAX_LENGTH,
    `タイトルは${SUBTASK_TITLE_MAX_LENGTH}文字以内で入力してください`,
  );

export function validateSubtaskTitle(
  input: unknown,
): { data: { title: string } } | { error: string; titleValue: string } {
  const title =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>).title
      : input;
  const parsed = subtaskTitleSchema.safeParse(title);
  if (!parsed.success) {
    const raw = typeof title === "string" ? title : "";
    return {
      error: parsed.error.issues[0]?.message ?? "タイトルを入力してください",
      titleValue: raw,
    };
  }
  return { data: { title: parsed.data } };
}

export function parseSubtaskTitleOrThrow(value: unknown): string {
  const parsed = subtaskTitleSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message ?? "タイトルを入力してください",
    );
  }
  return parsed.data;
}

async function getParentTodo(db: D1Database, todoId: number, userId: number) {
  const orm = drizzle(db, { schema });
  const [row] = await orm
    .select({ todo: schema.todo })
    .from(schema.todo)
    .innerJoin(schema.list, eq(schema.todo.listId, schema.list.id))
    .where(and(eq(schema.todo.id, todoId), eq(schema.list.userId, userId)))
    .limit(1);
  return row?.todo ?? null;
}

async function firstPosition(
  db: D1Database,
  todoId: number,
): Promise<string | null | undefined> {
  const orm = drizzle(db, { schema });
  const [first] = await orm
    .select({ position: schema.subtask.position })
    .from(schema.subtask)
    .where(eq(schema.subtask.todoId, todoId))
    .orderBy(asc(schema.subtask.position))
    .limit(1);
  return first?.position;
}

export async function listSubtasks(
  db: D1Database,
  todoId: number,
  userId: number,
): Promise<Subtask[]> {
  const parent = await getParentTodo(db, todoId, userId);
  if (!parent) {
    return [];
  }
  const orm = drizzle(db, { schema });
  return orm
    .select()
    .from(schema.subtask)
    .where(eq(schema.subtask.todoId, todoId))
    .orderBy(asc(schema.subtask.position), asc(schema.subtask.id));
}

export async function createSubtask(
  db: D1Database,
  todoId: number,
  userId: number,
  title: string,
): Promise<Subtask> {
  const parsedTitle = parseSubtaskTitleOrThrow(title);
  const parent = await getParentTodo(db, todoId, userId);
  if (!parent) {
    throw new Error("Todoが見つかりません");
  }
  const orm = drizzle(db, { schema });
  const [created] = await orm
    .insert(schema.subtask)
    .values({
      todoId,
      title: parsedTitle,
      position: positionBefore(await firstPosition(db, todoId)),
    })
    .returning();
  return created;
}

export async function getSubtaskForUser(
  db: D1Database,
  subtaskId: number,
  userId: number,
): Promise<Subtask | null> {
  const orm = drizzle(db, { schema });
  const [row] = await orm
    .select({ subtask: schema.subtask })
    .from(schema.subtask)
    .innerJoin(schema.todo, eq(schema.subtask.todoId, schema.todo.id))
    .innerJoin(schema.list, eq(schema.todo.listId, schema.list.id))
    .where(
      and(eq(schema.subtask.id, subtaskId), eq(schema.list.userId, userId)),
    )
    .limit(1);
  return row?.subtask ?? null;
}

export type SubtaskPatch = {
  title?: string;
  isDone?: boolean;
};

export async function setSubtaskDone(
  db: D1Database,
  subtaskId: number,
  userId: number,
  isDone: boolean,
): Promise<Subtask | null> {
  return patchSubtaskForUser(db, subtaskId, userId, { isDone });
}

export async function updateSubtaskTitle(
  db: D1Database,
  subtaskId: number,
  userId: number,
  title: string,
): Promise<Subtask | null> {
  const parsedTitle = parseSubtaskTitleOrThrow(title);
  return patchSubtaskForUser(db, subtaskId, userId, { title: parsedTitle });
}

export async function patchSubtaskForUser(
  db: D1Database,
  subtaskId: number,
  userId: number,
  patch: SubtaskPatch,
): Promise<Subtask | null> {
  const existing = await getSubtaskForUser(db, subtaskId, userId);
  if (!existing) {
    return null;
  }
  const set: SubtaskPatch = {};
  if (patch.title !== undefined) {
    set.title = parseSubtaskTitleOrThrow(patch.title);
  }
  if (patch.isDone !== undefined) {
    set.isDone = patch.isDone;
  }
  if (Object.keys(set).length === 0) {
    return existing;
  }
  const orm = drizzle(db, { schema });
  const [updated] = await orm
    .update(schema.subtask)
    .set(set)
    .where(eq(schema.subtask.id, subtaskId))
    .returning();
  return updated ?? null;
}

export async function deleteSubtask(
  db: D1Database,
  subtaskId: number,
  userId: number,
): Promise<boolean> {
  const existing = await getSubtaskForUser(db, subtaskId, userId);
  if (!existing) {
    return false;
  }
  const orm = drizzle(db, { schema });
  await orm.delete(schema.subtask).where(eq(schema.subtask.id, subtaskId));
  return true;
}

export async function copySubtasksToTodo(
  db: D1Database,
  fromTodoId: number,
  toTodoId: number,
): Promise<void> {
  const orm = drizzle(db, { schema });
  const sources = await orm
    .select()
    .from(schema.subtask)
    .where(eq(schema.subtask.todoId, fromTodoId))
    .orderBy(asc(schema.subtask.position), asc(schema.subtask.id));
  if (sources.length === 0) {
    return;
  }
  await orm.insert(schema.subtask).values(
    sources.map((s) => ({
      todoId: toTodoId,
      title: s.title,
      position: s.position,
      isDone: false,
    })),
  );
}

export async function countSubtasksByTodoIds(
  db: D1Database,
  todoIds: number[],
): Promise<Map<number, { total: number; done: number }>> {
  const counts = new Map<number, { total: number; done: number }>();
  if (todoIds.length === 0) {
    return counts;
  }
  const orm = drizzle(db, { schema });
  const rows = await orm
    .select({
      todoId: schema.subtask.todoId,
      total: sql<number>`count(*)`,
      done: sql<number>`sum(case when ${schema.subtask.isDone} then 1 else 0 end)`,
    })
    .from(schema.subtask)
    .where(
      sql`${schema.subtask.todoId} in (select value from json_each(${JSON.stringify(todoIds)}))`,
    )
    .groupBy(schema.subtask.todoId);
  for (const row of rows) {
    counts.set(row.todoId, {
      total: Number(row.total),
      done: Number(row.done),
    });
  }
  return counts;
}

export type SubtaskBulkUpdate = {
  id: number;
  title: string;
  isDone: boolean;
  destroy: boolean;
};
export type SubtaskBulkData = {
  updates: SubtaskBulkUpdate[];
  creates: { title: string }[];
};
export type SubtaskBulkRow = {
  id: number;
  title: string;
  isDone: boolean;
  destroy: boolean;
};

export function validateSubtaskBulk(
  body: Record<string, unknown>,
  existing: Subtask[],
):
  | { data: SubtaskBulkData }
  | { error: string; rows: SubtaskBulkRow[]; newSubtaskTitles: string[] } {
  const byId = new Map(existing.map((s) => [s.id, s]));
  const rawIds = toStringList((body as Record<string, unknown>).subtaskId);
  const seen = new Set<number>();
  const updates: SubtaskBulkUpdate[] = [];
  const rows: SubtaskBulkRow[] = [];
  const fail = (
    error: string,
  ): { error: string; rows: SubtaskBulkRow[]; newSubtaskTitles: string[] } => ({
    error,
    rows,
    newSubtaskTitles: toStringList(body.newSubtaskTitle),
  });
  for (const rawId of rawIds) {
    const id = parseNumericId(rawId);
    const current = id === null ? undefined : byId.get(id);
    if (id === null || !current || seen.has(id)) {
      return fail("サブタスクが見つかりません");
    }
    seen.add(id);
    const titleRaw = body[`subtaskTitle_${id}`];
    const title = typeof titleRaw === "string" ? titleRaw : "";
    const checked = validateSubtaskTitle({ title });
    if ("error" in checked) {
      rows.push({
        id,
        title,
        isDone: parseCheckbox(body[`subtaskDone_${id}`]),
        destroy: parseCheckbox(body[`subtaskDelete_${id}`]),
      });
      return fail(checked.error);
    }
    const row = {
      id,
      title: checked.data.title,
      isDone: parseCheckbox(body[`subtaskDone_${id}`]),
      destroy: parseCheckbox(body[`subtaskDelete_${id}`]),
    };
    updates.push(row);
    rows.push(row);
  }
  const creates: { title: string }[] = [];
  const newTitles = toStringList(body.newSubtaskTitle);
  for (const raw of newTitles) {
    if (raw.trim() === "") {
      continue;
    }
    const checked = validateSubtaskTitle({ title: raw });
    if ("error" in checked) {
      return {
        error: checked.error,
        rows,
        newSubtaskTitles: newTitles,
      };
    }
    creates.push({ title: checked.data.title });
  }
  return { data: { updates, creates } };
}
