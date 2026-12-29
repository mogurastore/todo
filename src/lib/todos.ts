import { and, asc, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import * as schema from "../../auth-schema";
import { getListForUser } from "./lists";
import { positionBefore, positionBetween } from "./ordering";

export const TODO_TITLE_MAX_LENGTH = 200;
export const TODO_MEMO_MAX_LENGTH = 5000;

export type Todo = typeof schema.todo.$inferSelect;

const JST_TIME_ZONE = "Asia/Tokyo";

const jstDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: JST_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function todayDateString(now: Date = new Date()): string {
  return jstDateFormatter.format(now);
}

export function yesterdayDateString(today: string): string {
  const [y, m, d] = today.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

export type DueDateStatus = "overdue" | "today";

export function dueDateStatus(
  dueDate: string,
  today: string,
): DueDateStatus | null {
  if (dueDate < today) {
    return "overdue";
  }
  if (dueDate === today) {
    return "today";
  }
  return null;
}

export const todoTitleSchema = z
  .string({ error: "タイトルを入力してください" })
  .trim()
  .min(1, "タイトルを入力してください")
  .max(
    TODO_TITLE_MAX_LENGTH,
    `タイトルは${TODO_TITLE_MAX_LENGTH}文字以内で入力してください`,
  );

const DUE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isValidDueDate(value: string): boolean {
  if (!DUE_DATE_PATTERN.test(value)) {
    return false;
  }
  const [y, m, d] = value.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export const todoDueDateSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) {
      return null;
    }
    if (typeof value !== "string" || value === "") {
      return typeof value === "string" ? null : value;
    }
    return value;
  },
  z.union([
    z.null(),
    z
      .string()
      .refine(
        isValidDueDate,
        "締め切り日は日付形式（YYYY-MM-DD）で入力してください",
      ),
  ]),
);

function parseIsToday(value: unknown): boolean {
  if (value === true) {
    return true;
  }
  if (typeof value !== "string") {
    return false;
  }
  return value === "on" || value === "true" || value === "1";
}

export const todoIsTodaySchema = z.preprocess(parseIsToday, z.boolean());

export const RECURRENCE_UNITS = ["day", "week", "month", "year"] as const;
export type RecurrenceUnit = (typeof RECURRENCE_UNITS)[number];

export const RECURRENCE_UNIT_LABELS: Record<RecurrenceUnit, string> = {
  day: "日",
  week: "週",
  month: "月",
  year: "年",
};

export const RECURRENCE_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;
export type RecurrenceWeekday = (typeof RECURRENCE_WEEKDAYS)[number];

export const RECURRENCE_WEEKDAY_LABELS: Record<RecurrenceWeekday, string> = {
  0: "日",
  1: "月",
  2: "火",
  3: "水",
  4: "木",
  5: "金",
  6: "土",
};

export function weekdayOfDueDate(dueDate: string): number {
  const [y, m, d] = dueDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function sortedUniqueWeekdays(weekdays: readonly number[]): number[] {
  return [...new Set(weekdays)].sort((a, b) => a - b);
}

function toDateString(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

function addDays(dateString: string, days: number): string {
  const [y, m, d] = dateString.split("-").map(Number);
  return toDateString(new Date(Date.UTC(y, m - 1, d + days)));
}

function sundayOfWeek(dateString: string): string {
  const weekday = weekdayOfDueDate(dateString);
  return addDays(dateString, -weekday);
}

function diffDays(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  const at = Date.UTC(ay, am - 1, ad);
  const bt = Date.UTC(by, bm - 1, bd);
  return Math.round((bt - at) / 86400000);
}

export function advanceWeeklyDueDate(
  dueDate: string,
  interval: number,
  weekdays: readonly number[],
): string {
  const sorted = sortedUniqueWeekdays(weekdays);
  const anchorSunday = sundayOfWeek(dueDate);
  const limit = interval * 7 + 7;
  for (let offset = 1; offset <= limit; offset++) {
    const candidate = addDays(dueDate, offset);
    if (!sorted.includes(weekdayOfDueDate(candidate))) {
      continue;
    }
    const candidateSunday = sundayOfWeek(candidate);
    const weeks = diffDays(anchorSunday, candidateSunday) / 7;
    if (weeks % interval === 0) {
      return candidate;
    }
  }
  return addDays(dueDate, interval * 7);
}

export const WEEKDAY_BITMASKS: Record<RecurrenceWeekday, number> = {
  0: 1,
  1: 2,
  2: 4,
  3: 8,
  4: 16,
  5: 32,
  6: 64,
};

export function toWeekdayBitmask(weekdays: readonly number[]): number {
  let mask = 0;
  for (const day of sortedUniqueWeekdays(weekdays)) {
    if (Number.isInteger(day) && day >= 0 && day <= 6) {
      mask |= 1 << day;
    }
  }
  return mask;
}

export function fromWeekdayBitmask(
  mask: number | null | undefined,
): number[] | null {
  if (
    mask === null ||
    mask === undefined ||
    !Number.isInteger(mask) ||
    mask <= 0
  ) {
    return null;
  }
  const out: number[] = [];
  for (let day = 0; day <= 6; day++) {
    if ((mask & (1 << day)) !== 0) {
      out.push(day);
    }
  }
  return out.length > 0 ? out : null;
}

export function formatRecurrenceLabel(
  interval: number,
  unit: RecurrenceUnit,
  weekdays: readonly number[] | null,
): string {
  if (unit !== "week" || !weekdays || weekdays.length === 0) {
    return `毎${interval}${RECURRENCE_UNIT_LABELS[unit]}`;
  }
  const names = sortedUniqueWeekdays(weekdays)
    .map((d) => RECURRENCE_WEEKDAY_LABELS[d as RecurrenceWeekday])
    .join("・");
  return `毎${interval}週 ${names}`;
}

export const TODO_RECURRENCE_INTERVAL_MIN = 1;
export const TODO_RECURRENCE_INTERVAL_MAX = 99;

export function advanceDueDate(
  dueDate: string,
  interval: number,
  unit: RecurrenceUnit,
): string {
  const [y, m, d] = dueDate.split("-").map(Number);
  if (unit === "day" || unit === "week") {
    const days = unit === "day" ? interval : interval * 7;
    const dt = new Date(Date.UTC(y, m - 1, d + days));
    return dt.toISOString().slice(0, 10);
  }
  const monthIndex = m - 1 + (unit === "month" ? interval : interval * 12);
  const targetYear = y + Math.floor(monthIndex / 12);
  const targetMonth = ((monthIndex % 12) + 12) % 12;
  const lastDay = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0),
  ).getUTCDate();
  const targetDay = Math.min(d, lastDay);
  const dt = new Date(Date.UTC(targetYear, targetMonth, targetDay));
  return dt.toISOString().slice(0, 10);
}

export const todoRecurrenceIntervalSchema = z.preprocess((value) => {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value === "number") {
    return value;
  }
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  const parsed = Number(value.trim());
  return Number.isNaN(parsed) ? value : parsed;
}, z
  .number({ error: "繰り返しの間隔は1から99の整数で入力してください" })
  .int("繰り返しの間隔は1から99の整数で入力してください")
  .min(
    TODO_RECURRENCE_INTERVAL_MIN,
    "繰り返しの間隔は1から99の整数で入力してください",
  )
  .max(
    TODO_RECURRENCE_INTERVAL_MAX,
    "繰り返しの間隔は1から99の整数で入力してください",
  )
  .nullable());

export const todoRecurrenceUnitSchema = z.preprocess((value) => {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  return value.trim();
}, z
  .enum(RECURRENCE_UNITS, { error: "繰り返しの単位を選択してください" })
  .nullable());

function normalizeRecurrenceWeekdaysInput(
  value: unknown,
): number[] | null | unknown {
  if (value === undefined || value === null) {
    return null;
  }
  const list = Array.isArray(value) ? value : [value];
  const parts: unknown[] = [];
  for (const item of list) {
    if (typeof item === "string" && item.includes(",")) {
      parts.push(...item.split(","));
    } else {
      parts.push(item);
    }
  }
  const filtered = parts
    .map((part) => (typeof part === "string" ? part.trim() : part))
    .filter((part) => part !== "" && part !== null && part !== undefined);
  if (filtered.length === 0) {
    return null;
  }
  return filtered.map((part) => {
    if (typeof part === "number") {
      return part;
    }
    if (typeof part === "string") {
      return Number(part);
    }
    return Number.NaN;
  });
}

export const todoRecurrenceWeekdaysSchema = z.preprocess(
  normalizeRecurrenceWeekdaysInput,
  z
    .array(
      z.number({ error: "繰り返し曜日を選択してください" }).int().min(0).max(6),
    )
    .nullable()
    .transform((value) =>
      value === null ? null : sortedUniqueWeekdays(value),
    ),
);

export const todoMemoSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) {
      return null;
    }
    if (typeof value !== "string") {
      return value;
    }
    if (value.trim() === "") {
      return null;
    }
    return value;
  },
  z.union([
    z.null(),
    z
      .string()
      .trim()
      .max(
        TODO_MEMO_MAX_LENGTH,
        `メモは${TODO_MEMO_MAX_LENGTH}文字以内で入力してください`,
      ),
  ]),
);

export const todoFormSchema = z
  .object({
    title: todoTitleSchema,
    memo: todoMemoSchema,
    dueDate: todoDueDateSchema,
    isToday: todoIsTodaySchema,
    recurrenceInterval: todoRecurrenceIntervalSchema,
    recurrenceUnit: todoRecurrenceUnitSchema,
    recurrenceWeekdays: todoRecurrenceWeekdaysSchema,
  })
  .superRefine((data, ctx) => {
    const hasRecurrence =
      data.recurrenceInterval !== null ||
      data.recurrenceUnit !== null ||
      data.recurrenceWeekdays !== null;
    if (!hasRecurrence) {
      return;
    }
    if (data.recurrenceWeekdays !== null && data.recurrenceUnit !== "week") {
      ctx.addIssue({
        code: "custom",
        message: "繰り返し曜日は週のときのみ設定できます",
        path: ["recurrenceWeekdays"],
      });
      return;
    }
    if (data.recurrenceInterval !== null && data.recurrenceUnit !== null) {
      if (data.dueDate === null) {
        ctx.addIssue({
          code: "custom",
          message: "繰り返しを設定するには締め切り日を入力してください",
          path: ["dueDate"],
        });
        return;
      }
      if (data.recurrenceUnit === "week") {
        if (data.recurrenceWeekdays === null) {
          ctx.addIssue({
            code: "custom",
            message: "繰り返し曜日を選択してください",
            path: ["recurrenceWeekdays"],
          });
          return;
        }
        if (!data.recurrenceWeekdays.includes(weekdayOfDueDate(data.dueDate))) {
          ctx.addIssue({
            code: "custom",
            message: "締め切り日は選択した曜日に合わせてください",
            path: ["dueDate"],
          });
        }
      }
      return;
    }
    if (data.recurrenceInterval === null) {
      ctx.addIssue({
        code: "custom",
        message: "繰り返しの間隔を入力してください",
        path: ["recurrenceInterval"],
      });
      return;
    }
    ctx.addIssue({
      code: "custom",
      message: "繰り返しの単位を選択してください",
      path: ["recurrenceUnit"],
    });
  });

export type TodoForm = z.infer<typeof todoFormSchema>;

export function validateTodoForm(input: unknown):
  | { data: TodoForm }
  | {
      error: string;
      titleValue: string;
      memoValue: string;
      dueDateValue: string;
      isTodayValue: boolean;
      recurrenceIntervalValue: string;
      recurrenceUnitValue: string;
      recurrenceWeekdaysValue: string[];
    } {
  const parsed = todoFormSchema.safeParse(input);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "タイトルを入力してください",
      titleValue: titleValueFrom(input),
      memoValue: memoValueFrom(input),
      dueDateValue: dueDateValueFrom(input),
      isTodayValue: isTodayValueFrom(input),
      recurrenceIntervalValue: recurrenceIntervalValueFrom(input),
      recurrenceUnitValue: recurrenceUnitValueFrom(input),
      recurrenceWeekdaysValue: recurrenceWeekdaysValueFrom(input),
    };
  }
  return { data: parsed.data };
}

function fieldValueFrom(input: unknown, key: string): string {
  if (typeof input !== "object" || input === null) {
    return "";
  }
  const value = (input as Record<string, unknown>)[key];
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    const first = value[0];
    return typeof first === "string" ? first : "";
  }
  return "";
}

function titleValueFrom(input: unknown): string {
  return fieldValueFrom(input, "title");
}

function memoValueFrom(input: unknown): string {
  return fieldValueFrom(input, "memo");
}

function dueDateValueFrom(input: unknown): string {
  return fieldValueFrom(input, "dueDate");
}

function isTodayValueFrom(input: unknown): boolean {
  if (typeof input !== "object" || input === null) {
    return false;
  }
  return parseIsToday((input as Record<string, unknown>).isToday);
}

function recurrenceIntervalValueFrom(input: unknown): string {
  return fieldValueFrom(input, "recurrenceInterval");
}

function recurrenceUnitValueFrom(input: unknown): string {
  return fieldValueFrom(input, "recurrenceUnit");
}

function recurrenceWeekdaysValueFrom(input: unknown): string[] {
  if (typeof input !== "object" || input === null) {
    return [];
  }
  const value = (input as Record<string, unknown>).recurrenceWeekdays;
  if (value === undefined || value === null) {
    return [];
  }
  const list = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  for (const item of list) {
    if (typeof item === "number" && Number.isInteger(item)) {
      out.push(String(item));
      continue;
    }
    if (typeof item === "string") {
      for (const part of item.split(",")) {
        const trimmed = part.trim();
        if (trimmed !== "") {
          out.push(trimmed);
        }
      }
    }
  }
  return [...new Set(out)].sort();
}

export async function listTodos(
  db: D1Database,
  listId: number,
  options?: { focusDate?: string },
): Promise<Todo[]> {
  const orm = drizzle(db, { schema });
  return orm
    .select()
    .from(schema.todo)
    .where(
      options?.focusDate === undefined
        ? eq(schema.todo.listId, listId)
        : and(
            eq(schema.todo.listId, listId),
            eq(schema.todo.focusDate, options.focusDate),
          ),
    )
    .orderBy(asc(schema.todo.position), asc(schema.todo.id));
}

export async function listTodosForUser(
  db: D1Database,
  userId: number,
  options?: { focusDate?: string },
): Promise<Todo[]> {
  const orm = drizzle(db, { schema });
  const rows = await orm
    .select({ todo: schema.todo })
    .from(schema.todo)
    .innerJoin(schema.list, eq(schema.todo.listId, schema.list.id))
    .where(
      options?.focusDate === undefined
        ? and(eq(schema.list.userId, userId), eq(schema.list.isArchived, false))
        : and(
            eq(schema.list.userId, userId),
            eq(schema.list.isArchived, false),
            eq(schema.todo.focusDate, options.focusDate),
          ),
    )
    .orderBy(asc(schema.todo.position), asc(schema.todo.id));
  return rows.map((row) => row.todo);
}

async function firstPosition(
  db: D1Database,
  listId: number,
): Promise<string | null | undefined> {
  const orm = drizzle(db, { schema });
  const [first] = await orm
    .select({ position: schema.todo.position })
    .from(schema.todo)
    .where(eq(schema.todo.listId, listId))
    .orderBy(asc(schema.todo.position))
    .limit(1);
  return first?.position;
}

export async function createTodo(
  db: D1Database,
  listId: number,
  title: string,
  focusDate?: string | null,
): Promise<Todo> {
  const orm = drizzle(db, { schema });
  const [created] = await orm
    .insert(schema.todo)
    .values({
      listId,
      title,
      position: positionBefore(await firstPosition(db, listId)),
      focusDate: focusDate ?? null,
    })
    .returning();
  return created;
}

export type TodoReorderScope =
  | { kind: "list"; listId: number }
  | { kind: "all" }
  | { kind: "focusDate"; focusDate: string };

export type MoveTodoToTopScope = TodoReorderScope;

export type TodoReorderSection = "active" | "completed";

export type ReorderTodoInput = {
  anchorId: number;
  direction: "before" | "after";
  scope: TodoReorderScope;
  section: TodoReorderSection;
};

export type ReorderTodoResult =
  | { status: "ok"; todo: Todo }
  | { status: "not-found" }
  | { status: "invalid" };

type ScopeTodoRow = {
  id: number;
  listId: number;
  position: string;
  isDone: boolean;
};

async function listScopeTodos(
  db: D1Database,
  userId: number,
  scope: TodoReorderScope,
): Promise<ScopeTodoRow[]> {
  const orm = drizzle(db, { schema });
  const condition =
    scope.kind === "list"
      ? and(
          eq(schema.todo.listId, scope.listId),
          eq(schema.list.userId, userId),
        )
      : scope.kind === "all"
        ? and(eq(schema.list.userId, userId), eq(schema.list.isArchived, false))
        : and(
            eq(schema.list.userId, userId),
            eq(schema.list.isArchived, false),
            eq(schema.todo.focusDate, scope.focusDate),
          );
  return orm
    .select({
      id: schema.todo.id,
      listId: schema.todo.listId,
      position: schema.todo.position,
      isDone: schema.todo.isDone,
    })
    .from(schema.todo)
    .innerJoin(schema.list, eq(schema.todo.listId, schema.list.id))
    .where(condition)
    .orderBy(asc(schema.todo.position), asc(schema.todo.id));
}

function sectionMatches(isDone: boolean, section: TodoReorderSection): boolean {
  return section === "completed" ? isDone : !isDone;
}

async function applyReorder(
  db: D1Database,
  existing: Todo,
  userId: number,
  input: ReorderTodoInput,
): Promise<ReorderTodoResult> {
  if (input.anchorId === existing.id) {
    return { status: "ok", todo: existing };
  }
  if (!sectionMatches(existing.isDone, input.section)) {
    return { status: "invalid" };
  }
  const scopeTodos = await listScopeTodos(db, userId, input.scope);
  const movingIndex = scopeTodos.findIndex((todo) => todo.id === existing.id);
  if (movingIndex === -1) {
    return { status: "invalid" };
  }
  const anchor = scopeTodos.find((todo) => todo.id === input.anchorId);
  if (!anchor || !sectionMatches(anchor.isDone, input.section)) {
    return { status: "invalid" };
  }
  const withoutMoving = scopeTodos.filter((todo) => todo.id !== existing.id);
  const anchorIndex = withoutMoving.findIndex(
    (todo) => todo.id === input.anchorId,
  );
  const insertIndex =
    input.direction === "before" ? anchorIndex : anchorIndex + 1;
  if (insertIndex === movingIndex) {
    return { status: "ok", todo: existing };
  }
  const beforeRow = withoutMoving[insertIndex - 1];
  const afterRow = withoutMoving[insertIndex];
  const orm = drizzle(db, { schema });
  if (beforeRow && afterRow && beforeRow.position >= afterRow.position) {
    const overallTodos = await listScopeTodos(
      db,
      userId,
      input.scope.kind === "focusDate" ? { kind: "all" } : input.scope,
    );
    const sharedPosition = beforeRow.position;
    const beforeOverallIndex = overallTodos.findIndex(
      (todo) => todo.id === beforeRow.id,
    );
    let clusterStart = beforeOverallIndex;
    while (
      clusterStart > 0 &&
      overallTodos[clusterStart - 1].position === sharedPosition
    ) {
      clusterStart--;
    }
    let clusterEnd = beforeOverallIndex + 1;
    while (
      clusterEnd < overallTodos.length &&
      overallTodos[clusterEnd].position === sharedPosition
    ) {
      clusterEnd++;
    }
    const previousPosition = overallTodos[clusterStart - 1]?.position;
    const nextPosition = overallTodos[clusterEnd]?.position;
    const clusterRows = overallTodos
      .slice(clusterStart, clusterEnd)
      .filter((todo) => todo.id !== existing.id);
    const beforeInCluster = clusterRows.findIndex(
      (todo) => todo.id === beforeRow.id,
    );
    clusterRows.splice(beforeInCluster + 1, 0, {
      id: existing.id,
      listId: existing.listId,
      position: existing.position,
      isDone: existing.isDone,
    });
    const statements: BatchItem<"sqlite">[] = [];
    let previous = previousPosition;
    for (const row of clusterRows) {
      const position = positionBetween(previous, nextPosition);
      previous = position;
      statements.push(
        orm
          .update(schema.todo)
          .set({ position })
          .where(
            and(eq(schema.todo.id, row.id), eq(schema.todo.listId, row.listId)),
          ),
      );
    }
    await orm.batch(
      statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
    );
    const fetched = await getTodoForUser(db, existing.id, userId);
    return fetched ? { status: "ok", todo: fetched } : { status: "invalid" };
  }
  const [updated] = await orm
    .update(schema.todo)
    .set({ position: positionBetween(beforeRow?.position, afterRow?.position) })
    .where(
      and(
        eq(schema.todo.id, existing.id),
        eq(schema.todo.listId, existing.listId),
      ),
    )
    .returning();
  return updated ? { status: "ok", todo: updated } : { status: "invalid" };
}

export async function reorderTodo(
  db: D1Database,
  todoId: number,
  userId: number,
  input: ReorderTodoInput,
): Promise<ReorderTodoResult> {
  const existing = await getTodoForUser(db, todoId, userId);
  if (!existing) {
    return { status: "not-found" };
  }
  return applyReorder(db, existing, userId, input);
}

export async function moveTodoToTop(
  db: D1Database,
  todoId: number,
  userId: number,
  scope: MoveTodoToTopScope,
): Promise<Todo | null> {
  const existing = await getTodoForUser(db, todoId, userId);
  if (!existing) {
    return null;
  }
  const section: TodoReorderSection = existing.isDone ? "completed" : "active";
  const scopeTodos = await listScopeTodos(db, userId, scope);
  const firstInSection = scopeTodos.find(
    (todo) => todo.isDone === existing.isDone,
  );
  if (!firstInSection) {
    return null;
  }
  if (firstInSection.id === existing.id) {
    return existing;
  }
  const result = await applyReorder(db, existing, userId, {
    anchorId: firstInSection.id,
    direction: "before",
    scope,
    section,
  });
  return result.status === "ok" ? result.todo : null;
}

export async function getTodoForUser(
  db: D1Database,
  todoId: number,
  userId: number,
): Promise<Todo | null> {
  const orm = drizzle(db, { schema });
  const [row] = await orm
    .select({ todo: schema.todo })
    .from(schema.todo)
    .innerJoin(schema.list, eq(schema.todo.listId, schema.list.id))
    .where(and(eq(schema.todo.id, todoId), eq(schema.list.userId, userId)))
    .limit(1);
  return row?.todo ?? null;
}

export async function updateTodo(
  db: D1Database,
  todoId: number,
  userId: number,
  input: {
    title: string;
    memo: string | null;
    dueDate: string | null;
    focusDate: string | null;
    recurrenceInterval: Todo["recurrenceInterval"];
    recurrenceUnit: Todo["recurrenceUnit"];
    recurrenceWeekdays: Todo["recurrenceWeekdays"];
  },
): Promise<Todo | null> {
  const existing = await getTodoForUser(db, todoId, userId);
  if (!existing) {
    return null;
  }
  const orm = drizzle(db, { schema });
  const [updated] = await orm
    .update(schema.todo)
    .set({
      title: input.title,
      memo: input.memo,
      dueDate: input.dueDate,
      focusDate: input.focusDate,
      recurrenceInterval: input.recurrenceInterval,
      recurrenceUnit: input.recurrenceUnit,
      recurrenceWeekdays: input.recurrenceWeekdays,
    })
    .where(
      and(eq(schema.todo.id, todoId), eq(schema.todo.listId, existing.listId)),
    )
    .returning();
  return updated ?? null;
}

export type TodoEditSubtaskUpdate = {
  id: number;
  title: string;
  isDone: boolean;
  destroy: boolean;
};

function orderCreatesForPrepend(
  titles: { title: string }[],
  firstPosition: string | null | undefined,
): { title: string; position: string }[] {
  let cursor = firstPosition;
  const ordered: { title: string; position: string }[] = [];
  for (const create of [...titles].reverse()) {
    const position = positionBefore(cursor);
    cursor = position;
    ordered.push({ title: create.title, position });
  }
  return ordered;
}

export async function saveTodoEdit(
  db: D1Database,
  todoId: number,
  userId: number,
  input: {
    title: string;
    memo: string | null;
    dueDate: string | null;
    focusDate: string | null;
    recurrenceInterval: Todo["recurrenceInterval"];
    recurrenceUnit: Todo["recurrenceUnit"];
    recurrenceWeekdays: Todo["recurrenceWeekdays"];
    subtaskUpdates: TodoEditSubtaskUpdate[];
    subtaskCreates: { title: string }[];
    targetListId?: number | null;
  },
): Promise<Todo | null> {
  const existing = await getTodoForUser(db, todoId, userId);
  if (!existing) {
    return null;
  }
  if (input.targetListId != null && input.targetListId !== existing.listId) {
    if ((await getListForUser(db, input.targetListId, userId)) === null) {
      return null;
    }
  }
  const newListId = input.targetListId ?? existing.listId;
  const isMove = newListId !== existing.listId;
  const newPosition = isMove
    ? positionBefore(await firstPosition(db, newListId))
    : undefined;
  const orm = drizzle(db, { schema });
  const rows = await orm
    .select({
      id: schema.subtask.id,
      title: schema.subtask.title,
      isDone: schema.subtask.isDone,
    })
    .from(schema.subtask)
    .where(eq(schema.subtask.todoId, todoId));
  const currentById = new Map(rows.map((row) => [row.id, row]));
  for (const update of input.subtaskUpdates) {
    if (!currentById.has(update.id)) {
      throw new Error("サブタスクが見つかりません");
    }
  }
  const statements: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]] = [
    orm
      .update(schema.todo)
      .set({
        title: input.title,
        memo: input.memo,
        dueDate: input.dueDate,
        focusDate: input.focusDate,
        recurrenceInterval: input.recurrenceInterval,
        recurrenceUnit: input.recurrenceUnit,
        recurrenceWeekdays: input.recurrenceWeekdays,
        ...(isMove ? { listId: newListId, position: newPosition } : {}),
      })
      .where(
        and(
          eq(schema.todo.id, todoId),
          eq(schema.todo.listId, existing.listId),
        ),
      ),
  ];
  for (const update of input.subtaskUpdates) {
    if (update.destroy) {
      statements.push(
        orm.delete(schema.subtask).where(eq(schema.subtask.id, update.id)),
      );
      continue;
    }
    const current = currentById.get(update.id);
    const patch: { title?: string; isDone?: boolean } = {};
    if (current && current.title !== update.title) {
      patch.title = update.title;
    }
    if (current && current.isDone !== update.isDone) {
      patch.isDone = update.isDone;
    }
    if (Object.keys(patch).length > 0) {
      statements.push(
        orm
          .update(schema.subtask)
          .set(patch)
          .where(eq(schema.subtask.id, update.id)),
      );
    }
  }
  if (input.subtaskCreates.length > 0) {
    const [first] = await orm
      .select({ position: schema.subtask.position })
      .from(schema.subtask)
      .where(eq(schema.subtask.todoId, todoId))
      .orderBy(asc(schema.subtask.position))
      .limit(1);
    for (const row of orderCreatesForPrepend(
      input.subtaskCreates,
      first?.position,
    )) {
      statements.push(
        orm.insert(schema.subtask).values({
          todoId,
          title: row.title,
          position: row.position,
          isDone: false,
        }),
      );
    }
  }
  await orm.batch(statements);
  return getTodoForUser(db, todoId, userId);
}

export async function setTodoDone(
  db: D1Database,
  todoId: number,
  userId: number,
  isDone: boolean,
): Promise<Todo | null> {
  const existing = await getTodoForUser(db, todoId, userId);
  if (!existing) {
    return null;
  }
  const orm = drizzle(db, { schema });
  const [updated] = await orm
    .update(schema.todo)
    .set({ isDone })
    .where(
      and(eq(schema.todo.id, todoId), eq(schema.todo.listId, existing.listId)),
    )
    .returning();
  if (!updated) {
    return null;
  }
  if (!existing.isDone && isDone) {
    await spawnNextTodo(db, updated);
  }
  return updated;
}

export async function setTodoFocusDate(
  db: D1Database,
  todoId: number,
  userId: number,
  focusDate: string | null,
): Promise<Todo | null> {
  const existing = await getTodoForUser(db, todoId, userId);
  if (!existing) {
    return null;
  }
  const orm = drizzle(db, { schema });
  const [updated] = await orm
    .update(schema.todo)
    .set({ focusDate })
    .where(
      and(eq(schema.todo.id, todoId), eq(schema.todo.listId, existing.listId)),
    )
    .returning();
  return updated ?? null;
}

async function findSpawnedTodo(
  db: D1Database,
  parentId: number,
): Promise<Todo | null> {
  const orm = drizzle(db, { schema });
  const [spawned] = await orm
    .select()
    .from(schema.todo)
    .where(eq(schema.todo.spawnedFromId, parentId))
    .limit(1);
  return spawned ?? null;
}

async function spawnNextTodo(db: D1Database, parent: Todo): Promise<void> {
  if (
    parent.recurrenceInterval === null ||
    parent.recurrenceUnit === null ||
    parent.dueDate === null ||
    !(RECURRENCE_UNITS as readonly string[]).includes(parent.recurrenceUnit)
  ) {
    return;
  }
  const unit = parent.recurrenceUnit as RecurrenceUnit;
  if (await findSpawnedTodo(db, parent.id)) {
    return;
  }
  const weekdays = fromWeekdayBitmask(parent.recurrenceWeekdays ?? null);
  const dueDate =
    unit === "week" && weekdays !== null
      ? advanceWeeklyDueDate(
          parent.dueDate,
          parent.recurrenceInterval,
          weekdays,
        )
      : advanceDueDate(parent.dueDate, parent.recurrenceInterval, unit);
  const orm = drizzle(db, { schema });
  try {
    const [spawned] = await orm
      .insert(schema.todo)
      .values({
        listId: parent.listId,
        title: parent.title,
        memo: parent.memo,
        dueDate,
        focusDate: null,
        recurrenceInterval: parent.recurrenceInterval,
        recurrenceUnit: parent.recurrenceUnit,
        recurrenceWeekdays: parent.recurrenceWeekdays,
        position: positionBefore(await firstPosition(db, parent.listId)),
        isDone: false,
        spawnedFromId: parent.id,
      })
      .returning({ id: schema.todo.id });
    if (spawned) {
      const { copySubtasksToTodo } = await import("./subtasks");
      await copySubtasksToTodo(db, parent.id, spawned.id);
    }
  } catch (e) {
    if (e instanceof Error && /unique/i.test(e.message)) {
      return;
    }
    throw e;
  }
}

export async function deleteTodo(
  db: D1Database,
  todoId: number,
  userId: number,
): Promise<boolean> {
  const existing = await getTodoForUser(db, todoId, userId);
  if (!existing) {
    return false;
  }
  const orm = drizzle(db, { schema });
  await orm
    .delete(schema.todo)
    .where(
      and(eq(schema.todo.id, todoId), eq(schema.todo.listId, existing.listId)),
    );
  return true;
}
