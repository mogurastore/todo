import { env } from "cloudflare:workers";
import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  type AuthBindings,
  getAuth,
  MCP_SCOPE,
  resolveMcpResource,
} from "./auth";
import { ensureDefaultList } from "./lists";
import { groupPlanCandidates, listPlanCandidates } from "./plan";
import {
  createSubtask,
  deleteSubtask,
  getSubtaskForUser,
  listSubtasks,
  type Subtask,
  setSubtaskDone,
  subtaskTitleSchema,
  updateSubtaskTitle,
} from "./subtasks";
import {
  createTodo,
  deleteTodo,
  fromWeekdayBitmask,
  getTodoForUser,
  listTodos,
  setTodoDone,
  type Todo,
  todayDateString,
  todoFormSchema,
  toWeekdayBitmask,
  updateTodo,
} from "./todos";

function serializeTodo(todo: Todo) {
  return {
    id: todo.id,
    title: todo.title,
    memo: todo.memo,
    dueDate: todo.dueDate,
    focusDate: todo.focusDate,
    recurrenceInterval: todo.recurrenceInterval,
    recurrenceUnit: todo.recurrenceUnit,
    recurrenceWeekdays: fromWeekdayBitmask(todo.recurrenceWeekdays ?? null),
    isDone: todo.isDone,
  };
}

function serializeSubtask(subtask: Subtask) {
  return {
    id: subtask.id,
    title: subtask.title,
    isDone: subtask.isDone,
  };
}

async function serializeTodoWithSubtasks(
  db: D1Database,
  userId: number,
  todo: Todo,
) {
  const subtasks = await listSubtasks(db, todo.id, userId);
  return {
    ...serializeTodo(todo),
    subtasks: subtasks.map(serializeSubtask),
  };
}

function okResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
    structuredContent: data as Record<string, unknown>,
  };
}

function errorResult(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    structuredContent: { error: message },
    isError: true as const,
  };
}

function resolveUserId(claims: { sub?: unknown }): number | null {
  if (typeof claims.sub !== "string") {
    return null;
  }
  const userId = Number(claims.sub);
  return Number.isInteger(userId) ? userId : null;
}

function firstIssueMessage(error: {
  issues: readonly { message: string }[];
}): string {
  return error.issues[0]?.message ?? "タイトルを入力してください";
}

const TODO_NOT_FOUND_MESSAGE = "Todoが見つかりません";
const SUBTASK_NOT_FOUND_MESSAGE = "サブタスクが見つかりません";

const statusSchema = z.enum(["all", "active", "completed"]).optional();
const recurrenceIntervalInput = z
  .union([z.number(), z.string()])
  .nullable()
  .optional();
const recurrenceUnitInput = z
  .string()
  .nullable()
  .optional()
  .describe("day・week・month・year のいずれか");
const recurrenceWeekdaysInput = z
  .union([z.number(), z.string(), z.array(z.union([z.number(), z.string()]))])
  .nullable()
  .optional()
  .describe("週のときの曜日。0=日〜6=土の複数可");
const isTodayInput = z.union([z.boolean(), z.string()]).optional();

export function buildTodoMcpServer(deps: {
  userId: number;
  db: D1Database;
}): McpServer {
  const { userId, db } = deps;
  const server = new McpServer({
    name: "todo-mcp",
    version: "0.1.0",
  });

  server.registerTool(
    "todo-list",
    {
      title: "Todoの一覧",
      description:
        "自分のデフォルトリストのTodoを一覧する。todayOnlyを指定すると今日の予定のみに絞る",
      inputSchema: z.object({
        status: statusSchema,
        todayOnly: z.boolean().optional(),
      }),
    },
    async ({ status, todayOnly }) => {
      const list = await ensureDefaultList(db, userId);
      const todos = todayOnly
        ? await listTodos(db, list.id, {
            focusDate: todayDateString(new Date()),
          })
        : await listTodos(db, list.id);
      const filtered =
        status === "completed"
          ? todos.filter((todo) => todo.isDone)
          : status === "active"
            ? todos.filter((todo) => !todo.isDone)
            : todos;
      const withSubtasks = await Promise.all(
        filtered.map((todo) => serializeTodoWithSubtasks(db, userId, todo)),
      );
      return okResult({ todos: withSubtasks });
    },
  );

  server.registerTool(
    "todo-get",
    {
      title: "Todoの取得",
      description: "指定IDのTodoを1件取得する",
      inputSchema: z.object({ id: z.number().int() }),
    },
    async ({ id }) => {
      const todo = await getTodoForUser(db, id, userId);
      if (!todo) {
        return errorResult(TODO_NOT_FOUND_MESSAGE);
      }
      return okResult({
        todo: await serializeTodoWithSubtasks(db, userId, todo),
      });
    },
  );

  server.registerTool(
    "todo-create",
    {
      title: "Todoの作成",
      description: "タイトルを指定してTodoを作成する",
      inputSchema: z.object({
        title: z.string(),
        memo: z.string().nullable().optional(),
        dueDate: z.string().nullable().optional(),
        isToday: isTodayInput,
        recurrenceInterval: recurrenceIntervalInput,
        recurrenceUnit: recurrenceUnitInput,
        recurrenceWeekdays: recurrenceWeekdaysInput,
      }),
    },
    async (input) => {
      const parsed = todoFormSchema.safeParse({
        title: input.title,
        memo: input.memo,
        dueDate: input.dueDate,
        isToday: input.isToday,
        recurrenceInterval: input.recurrenceInterval,
        recurrenceUnit: input.recurrenceUnit,
        recurrenceWeekdays: input.recurrenceWeekdays,
      });
      if (!parsed.success) {
        return errorResult(firstIssueMessage(parsed.error));
      }
      const list = await ensureDefaultList(db, userId);
      const created = await createTodo(db, list.id, parsed.data.title);
      const focusDate = parsed.data.isToday
        ? todayDateString(new Date())
        : null;
      const needsUpdate =
        parsed.data.memo !== null ||
        parsed.data.dueDate !== null ||
        focusDate !== null ||
        parsed.data.recurrenceInterval !== null ||
        parsed.data.recurrenceUnit !== null ||
        parsed.data.recurrenceWeekdays !== null;
      if (!needsUpdate) {
        return okResult({
          todo: await serializeTodoWithSubtasks(db, userId, created),
        });
      }
      const todo = await updateTodo(db, created.id, userId, {
        title: parsed.data.title,
        memo: parsed.data.memo,
        dueDate: parsed.data.dueDate,
        focusDate,
        recurrenceInterval: parsed.data.recurrenceInterval,
        recurrenceUnit: parsed.data.recurrenceUnit,
        recurrenceWeekdays:
          parsed.data.recurrenceWeekdays === null
            ? null
            : toWeekdayBitmask(parsed.data.recurrenceWeekdays),
      });
      if (!todo) {
        return errorResult(TODO_NOT_FOUND_MESSAGE);
      }
      return okResult({
        todo: await serializeTodoWithSubtasks(db, userId, todo),
      });
    },
  );

  server.registerTool(
    "todo-update",
    {
      title: "Todoの更新",
      description:
        "タイトル・メモ・締め切り日・フォーカス日・繰り返し設定を更新する",
      inputSchema: z.object({
        id: z.number().int(),
        title: z.string().optional(),
        memo: z.string().nullable().optional(),
        dueDate: z.string().nullable().optional(),
        isToday: isTodayInput,
        recurrenceInterval: recurrenceIntervalInput,
        recurrenceUnit: recurrenceUnitInput,
        recurrenceWeekdays: recurrenceWeekdaysInput,
      }),
    },
    async (input) => {
      const existing = await getTodoForUser(db, input.id, userId);
      if (!existing) {
        return errorResult(TODO_NOT_FOUND_MESSAGE);
      }
      const today = todayDateString(new Date());
      const parsed = todoFormSchema.safeParse({
        title: input.title ?? existing.title,
        memo: input.memo !== undefined ? input.memo : existing.memo,
        dueDate: input.dueDate !== undefined ? input.dueDate : existing.dueDate,
        isToday:
          input.isToday !== undefined
            ? input.isToday
            : existing.focusDate === today,
        recurrenceInterval:
          input.recurrenceInterval !== undefined
            ? input.recurrenceInterval
            : existing.recurrenceInterval,
        recurrenceUnit:
          input.recurrenceUnit !== undefined
            ? input.recurrenceUnit
            : existing.recurrenceUnit,
        recurrenceWeekdays:
          input.recurrenceWeekdays !== undefined
            ? input.recurrenceWeekdays
            : fromWeekdayBitmask(existing.recurrenceWeekdays),
      });
      if (!parsed.success) {
        return errorResult(firstIssueMessage(parsed.error));
      }
      const focusDate =
        input.isToday !== undefined
          ? parsed.data.isToday
            ? today
            : null
          : existing.focusDate;
      const updated = await updateTodo(db, existing.id, userId, {
        title: parsed.data.title,
        memo: parsed.data.memo,
        dueDate: parsed.data.dueDate,
        focusDate,
        recurrenceInterval: parsed.data.recurrenceInterval,
        recurrenceUnit: parsed.data.recurrenceUnit,
        recurrenceWeekdays:
          parsed.data.recurrenceWeekdays === null
            ? null
            : toWeekdayBitmask(parsed.data.recurrenceWeekdays),
      });
      if (!updated) {
        return errorResult(TODO_NOT_FOUND_MESSAGE);
      }
      return okResult({
        todo: await serializeTodoWithSubtasks(db, userId, updated),
      });
    },
  );

  server.registerTool(
    "todo-set-done",
    {
      title: "Todoの完了切替",
      description: "Todoの完了・未完了を切り替える",
      inputSchema: z.object({ id: z.number().int(), isDone: z.boolean() }),
    },
    async ({ id, isDone }) => {
      const updated = await setTodoDone(db, id, userId, isDone);
      if (!updated) {
        return errorResult(TODO_NOT_FOUND_MESSAGE);
      }
      return okResult({
        todo: await serializeTodoWithSubtasks(db, userId, updated),
      });
    },
  );

  server.registerTool(
    "todo-delete",
    {
      title: "Todoの削除",
      description: "指定IDのTodoを削除する",
      inputSchema: z.object({ id: z.number().int() }),
    },
    async ({ id }) => {
      const deleted = await deleteTodo(db, id, userId);
      if (!deleted) {
        return errorResult(TODO_NOT_FOUND_MESSAGE);
      }
      return okResult({ deleted: true, id });
    },
  );

  server.registerTool(
    "plan-candidates",
    {
      title: "予定候補の一覧",
      description:
        "今日の予定を組むための候補を昨日のフォーカス・締め切り日順・最近追加に分けて一覧する",
      inputSchema: z.object({}),
    },
    async () => {
      const today = todayDateString(new Date());
      const candidates = await listPlanCandidates(db, userId, today);
      const groups = groupPlanCandidates(candidates, today);
      return okResult({
        carryover: groups.carryover.map(serializeTodo),
        byDueDate: groups.byDueDate.map(serializeTodo),
        recent: groups.recent.map(serializeTodo),
      });
    },
  );

  server.registerTool(
    "plan-add",
    {
      title: "候補を今日の予定に追加",
      description: "指定IDのTodoを今日の予定に追加する",
      inputSchema: z.object({ id: z.number().int() }),
    },
    async ({ id }) => {
      const existing = await getTodoForUser(db, id, userId);
      if (!existing || existing.isDone) {
        return errorResult(TODO_NOT_FOUND_MESSAGE);
      }
      const updated = await updateTodo(db, existing.id, userId, {
        title: existing.title,
        memo: existing.memo,
        dueDate: existing.dueDate,
        focusDate: todayDateString(new Date()),
        recurrenceInterval: existing.recurrenceInterval,
        recurrenceUnit: existing.recurrenceUnit,
        recurrenceWeekdays: existing.recurrenceWeekdays,
      });
      if (!updated) {
        return errorResult(TODO_NOT_FOUND_MESSAGE);
      }
      return okResult({
        todo: await serializeTodoWithSubtasks(db, userId, updated),
      });
    },
  );

  server.registerTool(
    "subtask-list",
    {
      title: "サブタスクの一覧",
      description: "指定Todoのサブタスクを一覧する",
      inputSchema: z.object({ todoId: z.number().int() }),
    },
    async ({ todoId }) => {
      const parent = await getTodoForUser(db, todoId, userId);
      if (!parent) {
        return errorResult(TODO_NOT_FOUND_MESSAGE);
      }
      const subtasks = await listSubtasks(db, todoId, userId);
      return okResult({ subtasks: subtasks.map(serializeSubtask), todoId });
    },
  );

  server.registerTool(
    "subtask-create",
    {
      title: "サブタスクの作成",
      description: "指定Todoにサブタスクを追加する",
      inputSchema: z.object({ todoId: z.number().int(), title: z.string() }),
    },
    async ({ todoId, title }) => {
      const parent = await getTodoForUser(db, todoId, userId);
      if (!parent) {
        return errorResult(TODO_NOT_FOUND_MESSAGE);
      }
      const parsed = subtaskTitleSchema.safeParse(title);
      if (!parsed.success) {
        return errorResult(
          parsed.error.issues[0]?.message ?? "タイトルを入力してください",
        );
      }
      try {
        const created = await createSubtask(db, todoId, userId, parsed.data);
        return okResult({ subtask: serializeSubtask(created) });
      } catch (e) {
        if (e instanceof Error && e.message.includes("Todoが見つかりません")) {
          return errorResult(TODO_NOT_FOUND_MESSAGE);
        }
        throw e;
      }
    },
  );

  server.registerTool(
    "subtask-update",
    {
      title: "サブタスクの改名",
      description: "サブタスクのタイトルを変更する",
      inputSchema: z.object({ id: z.number().int(), title: z.string() }),
    },
    async ({ id, title }) => {
      const existing = await getSubtaskForUser(db, id, userId);
      if (!existing) {
        return errorResult(SUBTASK_NOT_FOUND_MESSAGE);
      }
      const parsed = subtaskTitleSchema.safeParse(title);
      if (!parsed.success) {
        return errorResult(
          parsed.error.issues[0]?.message ?? "タイトルを入力してください",
        );
      }
      const updated = await updateSubtaskTitle(db, id, userId, parsed.data);
      if (!updated) {
        return errorResult(SUBTASK_NOT_FOUND_MESSAGE);
      }
      return okResult({ subtask: serializeSubtask(updated) });
    },
  );

  server.registerTool(
    "subtask-set-done",
    {
      title: "サブタスクの完了切替",
      description: "サブタスクの完了・未完了を切り替える",
      inputSchema: z.object({ id: z.number().int(), isDone: z.boolean() }),
    },
    async ({ id, isDone }) => {
      const existing = await getSubtaskForUser(db, id, userId);
      if (!existing) {
        return errorResult(SUBTASK_NOT_FOUND_MESSAGE);
      }
      const updated = await setSubtaskDone(db, id, userId, isDone);
      if (!updated) {
        return errorResult(SUBTASK_NOT_FOUND_MESSAGE);
      }
      return okResult({ subtask: serializeSubtask(updated) });
    },
  );

  server.registerTool(
    "subtask-delete",
    {
      title: "サブタスクの削除",
      description: "指定IDのサブタスクを削除する",
      inputSchema: z.object({ id: z.number().int() }),
    },
    async ({ id }) => {
      const existing = await getSubtaskForUser(db, id, userId);
      if (!existing) {
        return errorResult(SUBTASK_NOT_FOUND_MESSAGE);
      }
      const deleted = await deleteSubtask(db, id, userId);
      if (!deleted) {
        return errorResult(SUBTASK_NOT_FOUND_MESSAGE);
      }
      return okResult({ deleted: true, id });
    },
  );

  return server;
}

export function createEmptyMcpHandler() {
  return createMcpHandler(
    () =>
      new McpServer({
        name: "todo-mcp",
        version: "0.1.0",
      }),
    {
      legacy: "reject",
    },
  );
}

export async function handleMcpRequest(
  request: Request,
  overrides?: Partial<AuthBindings>,
) {
  const auth = getAuth(overrides);
  const baseURL =
    overrides?.BETTER_AUTH_URL ??
    (env as unknown as AuthBindings).BETTER_AUTH_URL ??
    "http://localhost";
  const resource = resolveMcpResource(baseURL);
  const db = overrides?.DB ?? (env as unknown as AuthBindings).DB;
  const protectedHandler = requireMcpAuth(
    auth,
    (req, claims) => {
      if (!db) {
        throw new Error("DB バインディングがありません");
      }
      const userId = resolveUserId(claims as { sub?: unknown });
      if (userId === null) {
        return Response.json(
          {
            jsonrpc: "2.0",
            error: { code: -32003, message: "認証情報が無効です" },
            id: null,
          },
          { status: 401 },
        );
      }
      const mcpHandler = createMcpHandler(
        () => buildTodoMcpServer({ userId, db }),
        {
          legacy: "reject",
        },
      );
      return mcpHandler.fetch(req);
    },
    {
      resource,
      requiredScopes: [MCP_SCOPE],
      challengeScopes: [MCP_SCOPE, "offline_access"],
    },
  );
  return protectedHandler(request);
}
