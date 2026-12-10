import { and, asc, eq, isNotNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import * as schema from '../../auth-schema'
import { positionBefore } from './ordering'

export const TODO_TITLE_MAX_LENGTH = 200
export const TODO_MEMO_MAX_LENGTH = 5000

export type Todo = typeof schema.todo.$inferSelect

const JST_TIME_ZONE = 'Asia/Tokyo'

const jstDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: JST_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

export function todayDateString(now: Date = new Date()): string {
  return jstDateFormatter.format(now)
}

export function yesterdayDateString(today: string): string {
  const [y, m, d] = today.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() - 1)
  return dt.toISOString().slice(0, 10)
}

export const todoTitleSchema = z
  .string({ error: 'タイトルを入力してください' })
  .trim()
  .min(1, 'タイトルを入力してください')
  .max(TODO_TITLE_MAX_LENGTH, `タイトルは${TODO_TITLE_MAX_LENGTH}文字以内で入力してください`)

const DUE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function isValidDueDate(value: string): boolean {
  if (!DUE_DATE_PATTERN.test(value)) {
    return false
  }
  const [y, m, d] = value.split('-').map(Number)
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return false
  }
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export const todoDueDateSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) {
      return null
    }
    if (typeof value !== 'string' || value === '') {
      return typeof value === 'string' ? null : value
    }
    return value
  },
  z.union([z.null(), z.string().refine(isValidDueDate, '締め切り日は日付形式（YYYY-MM-DD）で入力してください')]),
)

function parseIsToday(value: unknown): boolean {
  if (value === true) {
    return true
  }
  if (typeof value !== 'string') {
    return false
  }
  return value === 'on' || value === 'true' || value === '1'
}

export const todoIsTodaySchema = z.preprocess(parseIsToday, z.boolean())

export const RECURRENCE_UNITS = ['day', 'week', 'month', 'year'] as const
export type RecurrenceUnit = (typeof RECURRENCE_UNITS)[number]

export const RECURRENCE_UNIT_LABELS: Record<RecurrenceUnit, string> = {
  day: '日',
  week: '週',
  month: '月',
  year: '年',
}

export const TODO_RECURRENCE_INTERVAL_MIN = 1
export const TODO_RECURRENCE_INTERVAL_MAX = 99

export function advanceDueDate(dueDate: string, interval: number, unit: RecurrenceUnit): string {
  const [y, m, d] = dueDate.split('-').map(Number)
  if (unit === 'day' || unit === 'week') {
    const days = unit === 'day' ? interval : interval * 7
    const dt = new Date(Date.UTC(y, m - 1, d + days))
    return dt.toISOString().slice(0, 10)
  }
  const monthIndex = m - 1 + (unit === 'month' ? interval : interval * 12)
  const targetYear = y + Math.floor(monthIndex / 12)
  const targetMonth = ((monthIndex % 12) + 12) % 12
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
  const targetDay = Math.min(d, lastDay)
  const dt = new Date(Date.UTC(targetYear, targetMonth, targetDay))
  return dt.toISOString().slice(0, 10)
}

export const todoRecurrenceIntervalSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) {
      return null
    }
    if (typeof value === 'number') {
      return value
    }
    if (typeof value !== 'string' || value.trim() === '') {
      return null
    }
    const parsed = Number(value.trim())
    return Number.isNaN(parsed) ? value : parsed
  },
  z
    .number({ error: '繰り返しの間隔は1から99の整数で入力してください' })
    .int('繰り返しの間隔は1から99の整数で入力してください')
    .min(TODO_RECURRENCE_INTERVAL_MIN, '繰り返しの間隔は1から99の整数で入力してください')
    .max(TODO_RECURRENCE_INTERVAL_MAX, '繰り返しの間隔は1から99の整数で入力してください')
    .nullable(),
)

export const todoRecurrenceUnitSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) {
      return null
    }
    if (typeof value !== 'string' || value.trim() === '') {
      return null
    }
    return value.trim()
  },
  z.enum(RECURRENCE_UNITS, { error: '繰り返しの単位を選択してください' }).nullable(),
)

export const todoMemoSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) {
      return null
    }
    if (typeof value !== 'string') {
      return value
    }
    if (value.trim() === '') {
      return null
    }
    return value
  },
  z.union([
    z.null(),
    z
      .string()
      .trim()
      .max(TODO_MEMO_MAX_LENGTH, `メモは${TODO_MEMO_MAX_LENGTH}文字以内で入力してください`),
  ]),
)

export const todoFormSchema = z
  .object({
    title: todoTitleSchema,
    memo: todoMemoSchema,
    dueDate: todoDueDateSchema,
    isToday: todoIsTodaySchema,
    recurrenceInterval: todoRecurrenceIntervalSchema,
    recurrenceUnit: todoRecurrenceUnitSchema,
  })
  .superRefine((data, ctx) => {
    const hasRecurrence = data.recurrenceInterval !== null || data.recurrenceUnit !== null
    if (!hasRecurrence) {
      return
    }
    if (data.recurrenceInterval !== null && data.recurrenceUnit !== null) {
      if (data.dueDate === null) {
        ctx.addIssue({
          code: 'custom',
          message: '繰り返しを設定するには締め切り日を入力してください',
          path: ['dueDate'],
        })
      }
      return
    }
    if (data.recurrenceInterval === null) {
      ctx.addIssue({
        code: 'custom',
        message: '繰り返しの間隔を入力してください',
        path: ['recurrenceInterval'],
      })
      return
    }
    ctx.addIssue({
      code: 'custom',
      message: '繰り返しの単位を選択してください',
      path: ['recurrenceUnit'],
    })
  })

export type TodoForm = z.infer<typeof todoFormSchema>

export function validateTodoForm(
  input: unknown,
):
  | { data: TodoForm }
  | {
      error: string
      titleValue: string
      memoValue: string
      dueDateValue: string
      isTodayValue: boolean
      recurrenceIntervalValue: string
      recurrenceUnitValue: string
    } {
  const parsed = todoFormSchema.safeParse(input)
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? 'タイトルを入力してください',
      titleValue: titleValueFrom(input),
      memoValue: memoValueFrom(input),
      dueDateValue: dueDateValueFrom(input),
      isTodayValue: isTodayValueFrom(input),
      recurrenceIntervalValue: recurrenceIntervalValueFrom(input),
      recurrenceUnitValue: recurrenceUnitValueFrom(input),
    }
  }
  return { data: parsed.data }
}

function fieldValueFrom(input: unknown, key: string): string {
  if (typeof input !== 'object' || input === null) {
    return ''
  }
  const value = (input as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : ''
}

function titleValueFrom(input: unknown): string {
  return fieldValueFrom(input, 'title')
}

function memoValueFrom(input: unknown): string {
  return fieldValueFrom(input, 'memo')
}

function dueDateValueFrom(input: unknown): string {
  return fieldValueFrom(input, 'dueDate')
}

function isTodayValueFrom(input: unknown): boolean {
  if (typeof input !== 'object' || input === null) {
    return false
  }
  return parseIsToday((input as Record<string, unknown>).isToday)
}

function recurrenceIntervalValueFrom(input: unknown): string {
  return fieldValueFrom(input, 'recurrenceInterval')
}

function recurrenceUnitValueFrom(input: unknown): string {
  return fieldValueFrom(input, 'recurrenceUnit')
}

export async function listTodos(
  db: D1Database,
  listId: number,
  options?: { focusDate?: string },
): Promise<Todo[]> {
  const orm = drizzle(db, { schema })
  return orm
    .select()
    .from(schema.todo)
    .where(
      options?.focusDate === undefined
        ? eq(schema.todo.listId, listId)
        : and(eq(schema.todo.listId, listId), eq(schema.todo.focusDate, options.focusDate)),
    )
    .orderBy(asc(schema.todo.position), asc(schema.todo.id))
}

async function firstPosition(
  db: D1Database,
  listId: number,
): Promise<string | null | undefined> {
  const orm = drizzle(db, { schema })
  const [first] = await orm
    .select({ position: schema.todo.position })
    .from(schema.todo)
    .where(and(eq(schema.todo.listId, listId), isNotNull(schema.todo.position)))
    .orderBy(asc(schema.todo.position))
    .limit(1)
  return first?.position
}

export async function createTodo(db: D1Database, listId: number, title: string): Promise<Todo> {
  const orm = drizzle(db, { schema })
  const [created] = await orm
    .insert(schema.todo)
    .values({ listId, title, position: positionBefore(await firstPosition(db, listId)) })
    .returning()
  return created
}

export async function getTodoForUser(
  db: D1Database,
  todoId: number,
  userId: number,
): Promise<Todo | null> {
  const orm = drizzle(db, { schema })
  const [row] = await orm
    .select({ todo: schema.todo })
    .from(schema.todo)
    .innerJoin(schema.list, eq(schema.todo.listId, schema.list.id))
    .where(and(eq(schema.todo.id, todoId), eq(schema.list.userId, userId)))
    .limit(1)
  return row?.todo ?? null
}

export async function updateTodo(
  db: D1Database,
  todoId: number,
  userId: number,
  input: {
    title: string
    memo: string | null
    dueDate: string | null
    focusDate: string | null
    recurrenceInterval: Todo['recurrenceInterval']
    recurrenceUnit: Todo['recurrenceUnit']
  },
): Promise<Todo | null> {
  const existing = await getTodoForUser(db, todoId, userId)
  if (!existing) {
    return null
  }
  const orm = drizzle(db, { schema })
  const [updated] = await orm
    .update(schema.todo)
    .set({
      title: input.title,
      memo: input.memo,
      dueDate: input.dueDate,
      focusDate: input.focusDate,
      recurrenceInterval: input.recurrenceInterval,
      recurrenceUnit: input.recurrenceUnit,
    })
    .where(and(eq(schema.todo.id, todoId), eq(schema.todo.listId, existing.listId)))
    .returning()
  return updated ?? null
}

export async function setTodoDone(
  db: D1Database,
  todoId: number,
  userId: number,
  isDone: boolean,
): Promise<Todo | null> {
  const existing = await getTodoForUser(db, todoId, userId)
  if (!existing) {
    return null
  }
  const orm = drizzle(db, { schema })
  const [updated] = await orm
    .update(schema.todo)
    .set({ isDone })
    .where(and(eq(schema.todo.id, todoId), eq(schema.todo.listId, existing.listId)))
    .returning()
  if (!updated) {
    return null
  }
  if (!existing.isDone && isDone) {
    await spawnNextTodo(db, updated)
  }
  return updated
}

async function findSpawnedTodo(db: D1Database, parentId: number): Promise<Todo | null> {
  const orm = drizzle(db, { schema })
  const [spawned] = await orm
    .select()
    .from(schema.todo)
    .where(eq(schema.todo.spawnedFromId, parentId))
    .limit(1)
  return spawned ?? null
}

async function spawnNextTodo(db: D1Database, parent: Todo): Promise<void> {
  if (
    parent.recurrenceInterval === null ||
    parent.recurrenceUnit === null ||
    parent.dueDate === null ||
    !(RECURRENCE_UNITS as readonly string[]).includes(parent.recurrenceUnit)
  ) {
    return
  }
  const unit = parent.recurrenceUnit as RecurrenceUnit
  if (await findSpawnedTodo(db, parent.id)) {
    return
  }
  const orm = drizzle(db, { schema })
  try {
    await orm.insert(schema.todo).values({
      listId: parent.listId,
      title: parent.title,
      memo: parent.memo,
      dueDate: advanceDueDate(parent.dueDate, parent.recurrenceInterval, unit),
      focusDate: null,
      recurrenceInterval: parent.recurrenceInterval,
      recurrenceUnit: parent.recurrenceUnit,
      position: positionBefore(await firstPosition(db, parent.listId)),
      isDone: false,
      spawnedFromId: parent.id,
    })
  } catch (e) {
    if (e instanceof Error && /unique/i.test(e.message)) {
      return
    }
    throw e
  }
}

export async function deleteTodo(
  db: D1Database,
  todoId: number,
  userId: number,
): Promise<boolean> {
  const existing = await getTodoForUser(db, todoId, userId)
  if (!existing) {
    return false
  }
  const orm = drizzle(db, { schema })
  await orm
    .delete(schema.todo)
    .where(and(eq(schema.todo.id, todoId), eq(schema.todo.listId, existing.listId)))
  return true
}
