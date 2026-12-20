import { env } from "cloudflare:workers";
import { type Context, Hono } from "hono";
import {
  archiveListForUser,
  createListForUser,
  deleteListForUser,
  ensureDefaultList,
  getListForUser,
  type List,
  listArchivedListsForUser,
  listListsForUser,
  renameListForUser,
  unarchiveListForUser,
  validateListForm,
} from "../lib/lists";
import {
  firstStringValue,
  parseCheckbox,
  parseListIdFromReturnTo,
  parseNumericId,
  type ReturnTo,
  resolveReturnTo,
  resolveReturnToFromRequest,
  toStringList,
} from "../lib/request";
import {
  countSubtasksByTodoIds,
  createSubtask,
  deleteSubtask,
  getSubtaskForUser,
  listSubtasks,
  patchSubtaskForUser,
  type Subtask,
  type SubtaskBulkRow,
  type SubtaskPatch,
  validateSubtaskBulk,
  validateSubtaskTitle,
} from "../lib/subtasks";
import {
  createTodo,
  deleteTodo,
  fromWeekdayBitmask,
  getTodoForUser,
  listTodos,
  listTodosForUser,
  moveTodoToTop,
  saveTodoEdit,
  setTodoDone,
  setTodoFocusDate,
  type Todo,
  type TodoForm,
  todayDateString,
  toWeekdayBitmask,
  validateTodoForm,
} from "../lib/todos";
import { requireAuth, type SessionUser } from "../middleware/session";
import { ArchivedListsPage } from "../views/archived-lists";
import { TodoNotFoundPage } from "../views/layout";
import { ListNewPage } from "../views/list-new";
import { SubtaskRow, TodoEditPage } from "../views/todo-edit";
import { TodoPage, TodoSections } from "../views/todo-list";

const app = new Hono<{ Variables: { user: SessionUser } }>();

async function loadTodoForEdit(
  db: D1Database,
  rawId: string | undefined,
  userId: number,
): Promise<Todo | null> {
  const id = parseNumericId(rawId ?? "");
  if (id === null) {
    return null;
  }
  return getTodoForUser(db, id, userId);
}

const TODO_PATCH_FIELDS = [
  "title",
  "listId",
  "isToday",
  "dueDate",
  "memo",
  "recurrenceInterval",
  "recurrenceUnit",
  "recurrenceWeekdays",
] as const;

const SUBTASK_PATCH_FIELDS = ["title", "isDone"] as const;

const ARCHIVED_TODO_EDIT_ERROR =
  "アーカイブ中のリストのTodoは編集できません。先に解除してください";

type PartialUpdateTodoLoad =
  { todo: Todo; isCurrentListArchived: boolean } | { todo: null };

async function loadTodoForPartialUpdate(
  rawId: string | undefined,
  userId: number,
): Promise<PartialUpdateTodoLoad> {
  const todo = await loadTodoForEdit(env.DB, rawId, userId);
  if (!todo) {
    return { todo: null };
  }
  const list = await getListForUser(env.DB, todo.listId, userId);
  return { todo, isCurrentListArchived: list?.isArchived ?? false };
}

async function loadSubtaskForPartialUpdate(
  rawTodoId: string | undefined,
  rawSubtaskId: string | undefined,
  userId: number,
): Promise<{
  todo: Todo;
  subtask: Subtask;
  isCurrentListArchived: boolean;
} | null> {
  const loaded = await loadTodoForPartialUpdate(rawTodoId, userId);
  if (!loaded.todo) {
    return null;
  }
  const subtaskId = parseNumericId(rawSubtaskId ?? "");
  const subtask =
    subtaskId === null
      ? null
      : await getSubtaskForUser(env.DB, subtaskId, userId);
  if (!subtask || subtask.todoId !== loaded.todo.id) {
    return null;
  }
  return {
    todo: loaded.todo,
    subtask,
    isCurrentListArchived: loaded.isCurrentListArchived,
  };
}

function patchTargetedFields(
  body: Record<string, unknown>,
  knownFields: readonly string[],
): Set<string> {
  if ("fields" in body) {
    const declared = new Set<string>();
    for (const raw of toStringList(body.fields)) {
      for (const part of raw.split(",")) {
        const name = part.trim();
        if (name !== "" && knownFields.includes(name)) {
          declared.add(name);
        }
      }
    }
    return declared;
  }
  const targeted = new Set<string>();
  for (const field of knownFields) {
    if (field in body) {
      targeted.add(field);
    }
  }
  return targeted;
}

async function resolveTargetList(
  listIdText: string,
  userId: number,
): Promise<{ list: List } | { error: "missing" | "archived" }> {
  const parsed = parseNumericId(listIdText);
  const targetList =
    parsed === null ? null : await getListForUser(env.DB, parsed, userId);
  if (!targetList) {
    return { error: "missing" };
  }
  if (targetList.isArchived) {
    return { error: "archived" };
  }
  return { list: targetList };
}

function todoEditInputFromValidated(data: TodoForm, focusDate: string | null) {
  return {
    title: data.title,
    memo: data.memo,
    dueDate: data.dueDate,
    focusDate,
    recurrenceInterval: data.recurrenceInterval,
    recurrenceUnit: data.recurrenceUnit,
    recurrenceWeekdays:
      data.recurrenceWeekdays === null
        ? null
        : toWeekdayBitmask(data.recurrenceWeekdays),
  };
}

function partialUpdateError(c: Context, message: string) {
  c.status(422);
  return c.html(
    <p role="status" aria-live="polite">
      {message}
    </p>,
  );
}

function partialUpdateNotFound(c: Context) {
  c.status(404);
  return c.html(<p>Todoが見つかりません</p>);
}

async function loadTodosForList(userId: number, focusOnly: boolean) {
  await ensureDefaultList(env.DB, userId);
  const todos = await listTodosForUser(
    env.DB,
    userId,
    focusOnly ? { focusDate: todayDateString(new Date()) } : undefined,
  );
  const counts = await countSubtasksByTodoIds(
    env.DB,
    todos.map((todo) => todo.id),
  );
  const lists = await listListsForUser(env.DB, userId);
  return { todos, counts, lists };
}

async function renderTodoEdit(
  c: Context,
  todo: Todo,
  userId: number,
  returnTo: ReturnTo,
  options?: {
    error?: string;
    titleValue?: string;
    listIdValue?: string;
    memoValue?: string;
    dueDateValue?: string;
    isTodayChecked?: boolean;
    recurrenceIntervalValue?: string;
    recurrenceUnitValue?: string;
    recurrenceWeekdaysValue?: string[];
    subtaskError?: string;
    subtaskRows?: SubtaskBulkRow[];
    newSubtaskTitles?: string[];
  },
) {
  const subtasks = await listSubtasks(env.DB, todo.id, userId);
  const lists = await listListsForUser(env.DB, userId);
  return c.render(
    <TodoEditPage
      todo={todo}
      subtasks={subtasks}
      lists={lists}
      returnTo={returnTo}
      error={options?.error}
      titleValue={options?.titleValue}
      listIdValue={options?.listIdValue}
      memoValue={options?.memoValue}
      dueDateValue={options?.dueDateValue}
      isTodayChecked={
        options?.isTodayChecked ??
        todo.focusDate === todayDateString(new Date())
      }
      recurrenceIntervalValue={options?.recurrenceIntervalValue}
      recurrenceUnitValue={options?.recurrenceUnitValue}
      recurrenceWeekdaysValue={options?.recurrenceWeekdaysValue}
      subtaskError={options?.subtaskError}
      subtaskRows={options?.subtaskRows}
      newSubtaskTitles={options?.newSubtaskTitles}
    />,
  );
}

app.get("/todos/:id/edit", requireAuth, async (c) => {
  const user = c.get("user");

  const todo = await loadTodoForEdit(
    env.DB,
    c.req.param("id"),
    Number(user.id),
  );
  if (!todo) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  const currentList = await getListForUser(
    env.DB,
    todo.listId,
    Number(user.id),
  );
  if (currentList?.isArchived) {
    c.status(400);
    return renderTodoEdit(
      c,
      todo,
      Number(user.id),
      resolveReturnToFromRequest(c),
      {
        error: ARCHIVED_TODO_EDIT_ERROR,
      },
    );
  }

  return renderTodoEdit(
    c,
    todo,
    Number(user.id),
    resolveReturnToFromRequest(c),
  );
});

app.post("/todos/:id/edit", requireAuth, async (c) => {
  const user = c.get("user");

  const todo = await loadTodoForEdit(
    env.DB,
    c.req.param("id"),
    Number(user.id),
  );
  if (!todo) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }
  const currentTodo = todo;

  const returnTo = resolveReturnToFromRequest(c);
  const body = await c.req.parseBody({ all: true });
  const validated = validateTodoForm(body);
  const existingSubtasks = await listSubtasks(env.DB, todo.id, Number(user.id));
  const subtaskResult = validateSubtaskBulk(body, existingSubtasks);
  const rawListId = Array.isArray(body.listId) ? body.listId[0] : body.listId;
  const listIdText = typeof rawListId === "string" ? rawListId.trim() : "";
  let targetListId: number | null = null;
  function renderArchivedError(value: string | undefined, message: string) {
    c.status(400);
    return renderTodoEdit(c, currentTodo, Number(user.id), returnTo, {
      error: message,
      titleValue:
        "error" in validated ? validated.titleValue : validated.data.title,
      listIdValue: value,
      memoValue:
        "error" in validated
          ? validated.memoValue
          : (validated.data.memo ?? ""),
      dueDateValue:
        "error" in validated
          ? validated.dueDateValue
          : (validated.data.dueDate ?? ""),
      isTodayChecked:
        "error" in validated ? validated.isTodayValue : validated.data.isToday,
      recurrenceIntervalValue:
        "error" in validated
          ? validated.recurrenceIntervalValue
          : (validated.data.recurrenceInterval?.toString() ?? ""),
      recurrenceUnitValue:
        "error" in validated
          ? validated.recurrenceUnitValue
          : (validated.data.recurrenceUnit ?? ""),
      recurrenceWeekdaysValue:
        "error" in validated
          ? validated.recurrenceWeekdaysValue
          : (validated.data.recurrenceWeekdays?.map(String) ?? []),
      subtaskError: "error" in subtaskResult ? subtaskResult.error : undefined,
      subtaskRows: "error" in subtaskResult ? subtaskResult.rows : undefined,
      newSubtaskTitles:
        "error" in subtaskResult
          ? subtaskResult.newSubtaskTitles
          : toStringList(body.newSubtaskTitle),
    });
  }
  function renderInvalidList(value: string) {
    return renderArchivedError(value, "移動先のリストが見つかりません");
  }
  if (listIdText !== "") {
    const resolved = await resolveTargetList(listIdText, Number(user.id));
    if ("error" in resolved) {
      return resolved.error === "missing"
        ? renderInvalidList(listIdText)
        : renderArchivedError(
            listIdText,
            "アーカイブ中のリストへは移動できません。先に解除してください",
          );
    }
    targetListId = resolved.list.id;
  }

  const currentList = await getListForUser(
    env.DB,
    todo.listId,
    Number(user.id),
  );
  if (currentList?.isArchived) {
    return renderArchivedError(
      listIdText !== "" ? listIdText : undefined,
      ARCHIVED_TODO_EDIT_ERROR,
    );
  }

  if ("error" in validated || "error" in subtaskResult) {
    c.status(400);
    return renderTodoEdit(c, todo, Number(user.id), returnTo, {
      error: "error" in validated ? validated.error : undefined,
      titleValue:
        "error" in validated ? validated.titleValue : validated.data.title,
      listIdValue: listIdText !== "" ? listIdText : undefined,
      memoValue:
        "error" in validated
          ? validated.memoValue
          : (validated.data.memo ?? ""),
      dueDateValue:
        "error" in validated
          ? validated.dueDateValue
          : (validated.data.dueDate ?? ""),
      isTodayChecked:
        "error" in validated ? validated.isTodayValue : validated.data.isToday,
      recurrenceIntervalValue:
        "error" in validated
          ? validated.recurrenceIntervalValue
          : (validated.data.recurrenceInterval?.toString() ?? ""),
      recurrenceUnitValue:
        "error" in validated
          ? validated.recurrenceUnitValue
          : (validated.data.recurrenceUnit ?? ""),
      recurrenceWeekdaysValue:
        "error" in validated
          ? validated.recurrenceWeekdaysValue
          : (validated.data.recurrenceWeekdays?.map(String) ?? []),
      subtaskError: "error" in subtaskResult ? subtaskResult.error : undefined,
      subtaskRows: "error" in subtaskResult ? subtaskResult.rows : undefined,
      newSubtaskTitles:
        "error" in subtaskResult
          ? subtaskResult.newSubtaskTitles
          : toStringList(body.newSubtaskTitle),
    });
  }

  const saved = await saveTodoEdit(env.DB, todo.id, Number(user.id), {
    ...todoEditInputFromValidated(
      validated.data,
      validated.data.isToday ? todayDateString(new Date()) : null,
    ),
    subtaskUpdates: subtaskResult.data.updates,
    subtaskCreates: subtaskResult.data.creates,
    targetListId,
  });
  if (!saved) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  return c.redirect(
    `/todos/${todo.id}/edit?returnTo=${encodeURIComponent(returnTo)}`,
  );
});

app.patch("/todos/:id", requireAuth, async (c) => {
  const user = c.get("user");

  const loaded = await loadTodoForPartialUpdate(
    c.req.param("id"),
    Number(user.id),
  );
  if (!loaded.todo) {
    return partialUpdateNotFound(c);
  }
  const todo = loaded.todo;
  if (loaded.isCurrentListArchived) {
    return partialUpdateError(c, ARCHIVED_TODO_EDIT_ERROR);
  }

  const body = await c.req.parseBody({ all: true });
  const targeted = patchTargetedFields(body, TODO_PATCH_FIELDS);

  let targetListId: number | null = null;
  if (targeted.has("listId")) {
    const resolved = await resolveTargetList(
      firstStringValue(body.listId).trim(),
      Number(user.id),
    );
    if ("error" in resolved) {
      return partialUpdateError(
        c,
        resolved.error === "missing"
          ? "移動先のリストが見つかりません"
          : "アーカイブ中のリストへは移動できません。先に解除してください",
      );
    }
    targetListId = resolved.list.id;
  }

  const targetedValue = (
    field: (typeof TODO_PATCH_FIELDS)[number],
    fallback: string,
  ): string => (targeted.has(field) ? firstStringValue(body[field]) : fallback);

  const today = todayDateString(new Date());
  const patchedFocusDate = targeted.has("isToday")
    ? "isToday" in body && parseCheckbox(firstStringValue(body.isToday))
      ? today
      : null
    : todo.focusDate;

  const validated = validateTodoForm({
    title: targetedValue("title", todo.title),
    memo: targetedValue("memo", todo.memo ?? ""),
    dueDate: targetedValue("dueDate", todo.dueDate ?? ""),
    isToday: patchedFocusDate === today,
    recurrenceInterval: targetedValue(
      "recurrenceInterval",
      todo.recurrenceInterval?.toString() ?? "",
    ),
    recurrenceUnit: targetedValue("recurrenceUnit", todo.recurrenceUnit ?? ""),
    recurrenceWeekdays: targeted.has("recurrenceWeekdays")
      ? toStringList(body.recurrenceWeekdays)
      : (fromWeekdayBitmask(todo.recurrenceWeekdays) ?? []).map(String),
  });
  if ("error" in validated) {
    return partialUpdateError(c, validated.error);
  }

  const saved = await saveTodoEdit(env.DB, todo.id, Number(user.id), {
    ...todoEditInputFromValidated(validated.data, patchedFocusDate),
    subtaskUpdates: [],
    subtaskCreates: [],
    targetListId,
  });
  if (!saved) {
    return partialUpdateNotFound(c);
  }

  return c.body(null, 204);
});

app.patch("/todos/:id/subtasks/:subtaskId", requireAuth, async (c) => {
  const user = c.get("user");

  const loaded = await loadSubtaskForPartialUpdate(
    c.req.param("id"),
    c.req.param("subtaskId"),
    Number(user.id),
  );
  if (!loaded) {
    return partialUpdateNotFound(c);
  }
  const subtask = loaded.subtask;

  if (loaded.isCurrentListArchived) {
    return partialUpdateError(c, ARCHIVED_TODO_EDIT_ERROR);
  }

  const body = await c.req.parseBody({ all: true });
  const targeted = patchTargetedFields(body, SUBTASK_PATCH_FIELDS);

  const patch: SubtaskPatch = {};
  if (targeted.has("title")) {
    const checked = validateSubtaskTitle({
      title: firstStringValue(body.title),
    });
    if ("error" in checked) {
      return partialUpdateError(c, checked.error);
    }
    patch.title = checked.data.title;
  }
  if (targeted.has("isDone")) {
    patch.isDone =
      "isDone" in body ? parseCheckbox(firstStringValue(body.isDone)) : false;
  }

  const patched = await patchSubtaskForUser(
    env.DB,
    subtask.id,
    Number(user.id),
    patch,
  );
  if (!patched) {
    return partialUpdateNotFound(c);
  }

  return c.body(null, 204);
});

app.post("/todos/:id/subtasks", requireAuth, async (c) => {
  const user = c.get("user");

  const loaded = await loadTodoForPartialUpdate(
    c.req.param("id"),
    Number(user.id),
  );
  if (!loaded.todo) {
    return partialUpdateNotFound(c);
  }
  if (loaded.isCurrentListArchived) {
    return partialUpdateError(c, ARCHIVED_TODO_EDIT_ERROR);
  }

  const body = await c.req.parseBody({ all: true });
  const checked = validateSubtaskTitle({
    title: firstStringValue(body.title),
  });
  if ("error" in checked) {
    return partialUpdateError(c, checked.error);
  }

  const created = await createSubtask(
    env.DB,
    loaded.todo.id,
    Number(user.id),
    checked.data.title,
  );

  c.status(201);
  return c.html(<SubtaskRow subtask={created} />);
});

app.delete("/todos/:id/subtasks/:subtaskId", requireAuth, async (c) => {
  const user = c.get("user");

  const loaded = await loadSubtaskForPartialUpdate(
    c.req.param("id"),
    c.req.param("subtaskId"),
    Number(user.id),
  );
  if (!loaded) {
    return partialUpdateNotFound(c);
  }

  if (loaded.isCurrentListArchived) {
    return partialUpdateError(c, ARCHIVED_TODO_EDIT_ERROR);
  }

  const deleted = await deleteSubtask(
    env.DB,
    loaded.subtask.id,
    Number(user.id),
  );
  if (!deleted) {
    return partialUpdateNotFound(c);
  }

  return c.body(null, 204);
});

app.post("/todos/:id/delete", requireAuth, async (c) => {
  const user = c.get("user");

  const todo = await loadTodoForEdit(
    env.DB,
    c.req.param("id"),
    Number(user.id),
  );
  if (!todo) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  const currentList = await getListForUser(
    env.DB,
    todo.listId,
    Number(user.id),
  );
  if (currentList?.isArchived) {
    c.status(400);
    return c.text(
      "アーカイブ中のリストのTodoは削除できません。先に解除してください",
    );
  }

  const returnTo = resolveReturnToFromRequest(c);
  await deleteTodo(env.DB, todo.id, Number(user.id));

  return c.redirect(returnTo);
});

app.post("/todos/:id/move-to-top", requireAuth, async (c) => {
  const user = c.get("user");

  const todo = await loadTodoForEdit(
    env.DB,
    c.req.param("id"),
    Number(user.id),
  );
  if (!todo) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  const currentList = await getListForUser(
    env.DB,
    todo.listId,
    Number(user.id),
  );
  if (currentList?.isArchived) {
    c.status(400);
    return c.text(
      "アーカイブ中のリストのTodoは並び替えできません。先に解除してください",
    );
  }

  const returnTo = resolveReturnToFromRequest(c);
  await moveTodoToTop(env.DB, todo.id, Number(user.id));

  return c.redirect(returnTo);
});

app.post("/todos/:id/toggle-today", requireAuth, async (c) => {
  const user = c.get("user");

  const todo = await loadTodoForEdit(
    env.DB,
    c.req.param("id"),
    Number(user.id),
  );
  if (!todo) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  const currentList = await getListForUser(
    env.DB,
    todo.listId,
    Number(user.id),
  );
  if (currentList?.isArchived) {
    c.status(400);
    return c.text(
      "アーカイブ中のリストのTodoは操作できません。先に解除してください",
    );
  }

  const returnTo = resolveReturnToFromRequest(c);
  const today = todayDateString(new Date());
  await setTodoFocusDate(
    env.DB,
    todo.id,
    Number(user.id),
    todo.focusDate === today ? null : today,
  );

  return c.redirect(returnTo);
});

app.post("/todos/:id/toggle", requireAuth, async (c) => {
  const user = c.get("user");

  const todo = await loadTodoForEdit(
    env.DB,
    c.req.param("id"),
    Number(user.id),
  );
  if (!todo) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  const currentList = await getListForUser(
    env.DB,
    todo.listId,
    Number(user.id),
  );
  if (currentList?.isArchived) {
    c.status(400);
    return c.text("アーカイブ中のリストは操作できません。先に解除してください");
  }

  const body = await c.req.parseBody({ all: true });
  const returnTo = resolveReturnTo(body.returnTo);

  await setTodoDone(env.DB, todo.id, Number(user.id), !todo.isDone);

  const listId = parseListIdFromReturnTo(returnTo);
  if (listId !== null) {
    const list = await getListForUser(env.DB, listId, Number(user.id));
    if (list) {
      const todos = await listTodos(env.DB, list.id);
      const counts = await countSubtasksByTodoIds(
        env.DB,
        todos.map((t) => t.id),
      );
      return c.html(
        <TodoSections todos={todos} counts={counts} returnTo={returnTo} />,
      );
    }
  }

  const { todos, counts } = await loadTodosForList(
    Number(user.id),
    returnTo === "/",
  );
  return c.html(
    <TodoSections todos={todos} counts={counts} returnTo={returnTo} />,
  );
});

app.get("/lists/new", requireAuth, async (c) => {
  const user = c.get("user");

  await ensureDefaultList(env.DB, Number(user.id));
  const lists = await listListsForUser(env.DB, Number(user.id));

  return c.render(<ListNewPage lists={lists} />);
});

app.post("/lists", requireAuth, async (c) => {
  const user = c.get("user");

  await ensureDefaultList(env.DB, Number(user.id));
  const body = await c.req.parseBody({ all: true });
  const validated = validateListForm(body);
  if ("error" in validated) {
    const lists = await listListsForUser(env.DB, Number(user.id));
    c.status(400);
    return c.render(
      <ListNewPage
        lists={lists}
        error={validated.error}
        nameValue={validated.nameValue}
      />,
    );
  }

  const created = await createListForUser(
    env.DB,
    Number(user.id),
    validated.data.name,
  );

  return c.redirect(`/lists/${created.id}`);
});

app.get("/lists/:id", requireAuth, async (c) => {
  const user = c.get("user");

  const listId = parseNumericId(c.req.param("id") ?? "");
  const list =
    listId === null
      ? null
      : await getListForUser(env.DB, listId, Number(user.id));
  if (!list) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  const todos = await listTodos(env.DB, list.id);
  const counts = await countSubtasksByTodoIds(
    env.DB,
    todos.map((todo) => todo.id),
  );
  const lists = await listListsForUser(env.DB, Number(user.id));
  const returnTo = `/lists/${list.id}` as ReturnTo;

  return c.render(
    <TodoPage
      todos={todos}
      counts={counts}
      returnTo={returnTo}
      lists={lists}
      currentList={list}
    />,
  );
});

app.post("/lists/:id/rename", requireAuth, async (c) => {
  const user = c.get("user");

  const listId = parseNumericId(c.req.param("id") ?? "");
  const list =
    listId === null
      ? null
      : await getListForUser(env.DB, listId, Number(user.id));
  if (!list) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }
  const currentList = list;

  async function renderListDetailWithError(
    listError: string,
    listNameValue: string,
  ) {
    const todos = await listTodos(env.DB, currentList.id);
    const counts = await countSubtasksByTodoIds(
      env.DB,
      todos.map((todo) => todo.id),
    );
    const lists = await listListsForUser(env.DB, Number(user.id));
    const archivedLists = await listArchivedListsForUser(
      env.DB,
      Number(user.id),
    );
    const current =
      lists.find((item) => item.id === currentList.id) ??
      archivedLists.find((item) => item.id === currentList.id) ??
      currentList;
    const returnTo = `/lists/${currentList.id}` as ReturnTo;
    c.status(400);
    return c.render(
      <TodoPage
        todos={todos}
        counts={counts}
        returnTo={returnTo}
        lists={lists}
        currentList={current}
        listError={listError}
        listNameValue={listNameValue}
      />,
    );
  }

  if (list.isDefault) {
    return renderListDetailWithError(
      "デフォルトのリスト名は変更できません",
      list.name,
    );
  }

  if (list.isArchived) {
    return renderListDetailWithError(
      "アーカイブ中のリスト名は変更できません。先に解除してください",
      list.name,
    );
  }

  const body = await c.req.parseBody({ all: true });
  const validated = validateListForm(body);
  if ("error" in validated) {
    return renderListDetailWithError(validated.error, validated.nameValue);
  }

  const renamed = await renameListForUser(
    env.DB,
    list.id,
    Number(user.id),
    validated.data.name,
  );
  if (!renamed) {
    const current = await getListForUser(env.DB, list.id, Number(user.id));
    if (current?.isArchived) {
      return renderListDetailWithError(
        "アーカイブ中のリスト名は変更できません。先に解除してください",
        validated.data.name,
      );
    }
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  return c.redirect(`/lists/${list.id}`);
});

app.post("/lists/:id/delete", requireAuth, async (c) => {
  const user = c.get("user");

  const listId = parseNumericId(c.req.param("id") ?? "");
  const list =
    listId === null
      ? null
      : await getListForUser(env.DB, listId, Number(user.id));
  if (!list) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  if (list.isDefault) {
    const todos = await listTodos(env.DB, list.id);
    const counts = await countSubtasksByTodoIds(
      env.DB,
      todos.map((todo) => todo.id),
    );
    const lists = await listListsForUser(env.DB, Number(user.id));
    const returnTo = `/lists/${list.id}` as ReturnTo;
    c.status(400);
    return c.render(
      <TodoPage
        todos={todos}
        counts={counts}
        returnTo={returnTo}
        lists={lists}
        currentList={list}
        listError="デフォルトのリストは削除できません"
        listNameValue={list.name}
      />,
    );
  }

  const deleted = await deleteListForUser(env.DB, list.id, Number(user.id));
  if (!deleted) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  return c.redirect("/all");
});

app.post("/lists/:id/archive", requireAuth, async (c) => {
  const user = c.get("user");

  const listId = parseNumericId(c.req.param("id") ?? "");
  const list =
    listId === null
      ? null
      : await getListForUser(env.DB, listId, Number(user.id));
  if (!list) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  if (list.isDefault) {
    const todos = await listTodos(env.DB, list.id);
    const counts = await countSubtasksByTodoIds(
      env.DB,
      todos.map((todo) => todo.id),
    );
    const lists = await listListsForUser(env.DB, Number(user.id));
    const returnTo = `/lists/${list.id}` as ReturnTo;
    c.status(400);
    return c.render(
      <TodoPage
        todos={todos}
        counts={counts}
        returnTo={returnTo}
        lists={lists}
        currentList={list}
        listError="デフォルトのリストはアーカイブできません"
        listNameValue={list.name}
      />,
    );
  }

  if (list.isArchived) {
    return c.redirect("/all");
  }

  const archived = await archiveListForUser(env.DB, list.id, Number(user.id));
  if (!archived) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  return c.redirect("/all");
});

app.post("/lists/:id/unarchive", requireAuth, async (c) => {
  const user = c.get("user");

  const listId = parseNumericId(c.req.param("id") ?? "");
  const list =
    listId === null
      ? null
      : await getListForUser(env.DB, listId, Number(user.id));
  if (!list) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  if (list.isDefault) {
    const todos = await listTodos(env.DB, list.id);
    const counts = await countSubtasksByTodoIds(
      env.DB,
      todos.map((todo) => todo.id),
    );
    const lists = await listListsForUser(env.DB, Number(user.id));
    const returnTo = `/lists/${list.id}` as ReturnTo;
    c.status(400);
    return c.render(
      <TodoPage
        todos={todos}
        counts={counts}
        returnTo={returnTo}
        lists={lists}
        currentList={list}
        listError="デフォルトのリストはアーカイブ解除できません"
        listNameValue={list.name}
      />,
    );
  }

  if (!list.isArchived) {
    return c.redirect(`/lists/${list.id}`);
  }

  const unarchived = await unarchiveListForUser(
    env.DB,
    list.id,
    Number(user.id),
  );
  if (!unarchived) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  return c.redirect(`/lists/${list.id}`);
});

app.get("/", requireAuth, async (c) => {
  const user = c.get("user");

  const { todos, counts, lists } = await loadTodosForList(
    Number(user.id),
    true,
  );

  return c.render(
    <TodoPage todos={todos} counts={counts} returnTo="/" lists={lists} />,
  );
});

app.get("/all", requireAuth, async (c) => {
  const user = c.get("user");

  const { todos, counts, lists } = await loadTodosForList(
    Number(user.id),
    false,
  );

  return c.render(
    <TodoPage todos={todos} counts={counts} returnTo="/all" lists={lists} />,
  );
});

app.get("/archived", requireAuth, async (c) => {
  const user = c.get("user");

  const lists = await listListsForUser(env.DB, Number(user.id));
  const archivedLists = await listArchivedListsForUser(env.DB, Number(user.id));

  return c.render(
    <ArchivedListsPage lists={lists} archivedLists={archivedLists} />,
  );
});

app.post("/todos", requireAuth, async (c) => {
  const user = c.get("user");

  const body = await c.req.parseBody({ all: true });
  const returnTo = resolveReturnTo(body.returnTo);
  const validated = validateTodoForm(body);

  const listId = parseListIdFromReturnTo(returnTo);
  const targetList =
    listId === null
      ? await ensureDefaultList(env.DB, Number(user.id))
      : await getListForUser(env.DB, listId, Number(user.id));
  if (!targetList) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  if (targetList.isArchived) {
    const todos = await listTodos(env.DB, targetList.id);
    const counts = await countSubtasksByTodoIds(
      env.DB,
      todos.map((todo) => todo.id),
    );
    const lists = await listListsForUser(env.DB, Number(user.id));
    const archivedLists = await listArchivedListsForUser(
      env.DB,
      Number(user.id),
    );
    const current =
      archivedLists.find((item) => item.id === targetList.id) ?? targetList;
    c.status(400);
    return c.render(
      <TodoPage
        todos={todos}
        counts={counts}
        returnTo={returnTo}
        lists={lists}
        currentList={current}
        error="アーカイブ中のリストにはTodoを作成できません。先に解除してください"
        titleValue={typeof body.title === "string" ? body.title : ""}
      />,
    );
  }

  if ("error" in validated) {
    const todos =
      listId === null
        ? await listTodosForUser(
            env.DB,
            Number(user.id),
            returnTo === "/"
              ? { focusDate: todayDateString(new Date()) }
              : undefined,
          )
        : await listTodos(env.DB, targetList.id);
    const counts = await countSubtasksByTodoIds(
      env.DB,
      todos.map((todo) => todo.id),
    );
    const lists = await listListsForUser(env.DB, Number(user.id));
    c.status(400);
    return c.render(
      <TodoPage
        todos={todos}
        counts={counts}
        returnTo={returnTo}
        lists={lists}
        error={validated.error}
        titleValue={validated.titleValue}
      />,
    );
  }

  const focusDate = returnTo === "/" ? todayDateString(new Date()) : null;
  await createTodo(env.DB, targetList.id, validated.data.title, focusDate);

  return c.redirect(returnTo);
});

export default app;
