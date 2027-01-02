import { env } from "cloudflare:workers";
import { type Context, Hono } from "hono";
import {
  archiveListForUser,
  createListForUser,
  deleteListForUser,
  ensureDefaultList,
  getListForUser,
  listAllListsForUser,
  listArchivedListsForUser,
  listListsForUser,
  renameListForUser,
  unarchiveListForUser,
  validateListForm,
} from "../lib/lists";
import {
  parseListIdFromReturnTo,
  parseNumericId,
  type ReturnTo,
  resolveReturnTo,
  resolveReturnToFromRequest,
} from "../lib/request";
import {
  countSubtasksByTodoIds,
  createSubtask,
  deleteSubtask,
  getSubtaskForUser,
  listSubtasks,
  setSubtaskDone,
  updateSubtaskTitle,
  validateSubtaskTitle,
} from "../lib/subtasks";
import {
  createTodo,
  deleteTodo,
  fromWeekdayBitmask,
  getTodoForUser,
  listTodosForDisplay,
  listTodosForUserForDisplay,
  moveTodoToTop,
  saveTodoEdit,
  setTodoDone,
  setTodoFocusDate,
  type Todo,
  todayDateString,
  toWeekdayBitmask,
  validateTodoForm,
} from "../lib/todos";
import { requireAuth, type SessionUser } from "../middleware/session";
import { ArchivedListsPage } from "../views/archived-lists";
import { TodoNotFoundPage } from "../views/layout";
import { ListNewPage } from "../views/list-new";
import {
  TodoEditDueDateError,
  TodoEditDueDateSection,
  TodoEditPage,
  TodoEditSubtaskList,
  TodoEditSubtaskSection,
} from "../views/todo-edit";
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

async function loadTodosForList(userId: number, focusOnly: boolean) {
  await ensureDefaultList(env.DB, userId);
  const { todos, completedTotal } = await listTodosForUserForDisplay(
    env.DB,
    userId,
    focusOnly ? { focusDate: todayDateString(new Date()) } : undefined,
  );
  const counts = await countSubtasksByTodoIds(
    env.DB,
    todos.map((todo) => todo.id),
  );
  const lists = await listListsForUser(env.DB, userId);
  return { todos, completedTotal, counts, lists };
}

async function renderTodoEdit(
  c: Context,
  todo: Todo,
  userId: number,
  returnTo: ReturnTo,
) {
  const lists = await listAllListsForUser(env.DB, userId);
  const subtasks = await listSubtasks(env.DB, todo.id, userId);
  return c.render(
    <TodoEditPage
      todo={todo}
      subtasks={subtasks}
      returnTo={returnTo}
      lists={lists}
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

  const body = await c.req.parseBody({ all: true });
  const validated = validateTodoForm(
    "title" in body ? body : { ...body, title: todo.title },
  );
  const rawListId = Array.isArray(body.listId) ? body.listId[0] : body.listId;
  const listIdText = typeof rawListId === "string" ? rawListId.trim() : "";
  let targetListId: number | null = todo.listId;
  let listError: string | undefined;
  if (listIdText !== "") {
    const parsed = parseNumericId(listIdText);
    const targetList =
      parsed === null
        ? null
        : await getListForUser(env.DB, parsed, Number(user.id));
    if (!targetList) {
      listError = "移動先のリストが見つかりません";
    } else {
      targetListId = targetList.id;
    }
  }
  if ("error" in validated || listError) {
    return c.text("", 400);
  }

  const saved = await saveTodoEdit(env.DB, todo.id, Number(user.id), {
    title: validated.data.title,
    memo: "memo" in body ? validated.data.memo : todo.memo,
    dueDate: todo.dueDate,
    focusDate:
      "isToday" in body
        ? validated.data.isToday
          ? todayDateString(new Date())
          : null
        : todo.focusDate,
    recurrenceInterval: todo.recurrenceInterval,
    recurrenceUnit: todo.recurrenceUnit,
    recurrenceWeekdays: todo.recurrenceWeekdays,
    targetListId,
  });
  if (!saved) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  return c.text("", 200);
});

app.post("/todos/:id/edit/due-date", requireAuth, async (c) => {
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

  const body = await c.req.parseBody({ all: true });
  const rawDueDate = Array.isArray(body.dueDate)
    ? body.dueDate[0]
    : body.dueDate;
  const hasRecurrenceFields =
    "recurrenceInterval" in body ||
    "recurrenceUnit" in body ||
    "recurrenceWeekdays" in body;
  const recurrenceFields = hasRecurrenceFields
    ? {
        recurrenceInterval: body.recurrenceInterval,
        recurrenceUnit: body.recurrenceUnit,
        recurrenceWeekdays: body.recurrenceWeekdays,
      }
    : {
        recurrenceInterval: todo.recurrenceInterval,
        recurrenceUnit: todo.recurrenceUnit,
        recurrenceWeekdays: fromWeekdayBitmask(todo.recurrenceWeekdays),
      };
  const validated = validateTodoForm({
    title: todo.title,
    memo: todo.memo,
    dueDate: typeof rawDueDate === "string" ? rawDueDate : "",
    isToday: todo.focusDate === todayDateString(new Date()),
    ...recurrenceFields,
  });
  if ("error" in validated) {
    return c.html(<TodoEditDueDateError error={validated.error} />);
  }

  const saved = await saveTodoEdit(env.DB, todo.id, Number(user.id), {
    title: todo.title,
    memo: todo.memo,
    dueDate: validated.data.dueDate,
    focusDate: todo.focusDate,
    recurrenceInterval: validated.data.recurrenceInterval,
    recurrenceUnit: validated.data.recurrenceUnit,
    recurrenceWeekdays:
      validated.data.recurrenceWeekdays === null
        ? null
        : toWeekdayBitmask(validated.data.recurrenceWeekdays),
    targetListId: todo.listId,
  });
  if (!saved) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  c.header("HX-Retarget", "#due-date-section");
  c.header("HX-Reswap", "outerHTML");
  return c.html(<TodoEditDueDateSection todo={saved} />);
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

  const body = await c.req.parseBody({ all: true });
  const returnTo = resolveReturnTo(body.returnTo);

  await setTodoDone(env.DB, todo.id, Number(user.id), !todo.isDone);

  const listId = parseListIdFromReturnTo(returnTo);
  if (listId !== null) {
    const list = await getListForUser(env.DB, listId, Number(user.id));
    if (list) {
      const { todos, completedTotal } = await listTodosForDisplay(
        env.DB,
        list.id,
      );
      const counts = await countSubtasksByTodoIds(
        env.DB,
        todos.map((t) => t.id),
      );
      return c.html(
        <TodoSections
          todos={todos}
          counts={counts}
          returnTo={returnTo}
          completedTotal={completedTotal}
        />,
      );
    }
  }

  const { todos, completedTotal, counts } = await loadTodosForList(
    Number(user.id),
    returnTo === "/",
  );
  return c.html(
    <TodoSections
      todos={todos}
      counts={counts}
      returnTo={returnTo}
      completedTotal={completedTotal}
    />,
  );
});

app.post("/todos/:id/subtasks/:subtaskId/toggle", requireAuth, async (c) => {
  const user = c.get("user");

  function renderNotFound() {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  const todoId = parseNumericId(c.req.param("id") ?? "");
  const subtaskId = parseNumericId(c.req.param("subtaskId") ?? "");
  const subtask =
    subtaskId === null
      ? null
      : await getSubtaskForUser(env.DB, subtaskId, Number(user.id));
  if (todoId === null || !subtask || subtask.todoId !== todoId) {
    return renderNotFound();
  }

  const updated = await setSubtaskDone(
    env.DB,
    subtask.id,
    Number(user.id),
    !subtask.isDone,
  );
  if (!updated) {
    return renderNotFound();
  }

  const subtasks = await listSubtasks(env.DB, todoId, Number(user.id));
  return c.html(<TodoEditSubtaskList todoId={todoId} subtasks={subtasks} />);
});

app.post("/todos/:id/subtasks/:subtaskId/title", requireAuth, async (c) => {
  const user = c.get("user");

  function renderNotFound() {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  const todoId = parseNumericId(c.req.param("id") ?? "");
  const subtaskId = parseNumericId(c.req.param("subtaskId") ?? "");
  const subtask =
    subtaskId === null
      ? null
      : await getSubtaskForUser(env.DB, subtaskId, Number(user.id));
  if (todoId === null || !subtask || subtask.todoId !== todoId) {
    return renderNotFound();
  }

  const body = await c.req.parseBody({ all: true });
  const validated = validateSubtaskTitle(body.title);
  if ("error" in validated) {
    return c.text("", 400);
  }

  const updated = await updateSubtaskTitle(
    env.DB,
    subtask.id,
    Number(user.id),
    validated.data.title,
  );
  if (!updated) {
    return renderNotFound();
  }

  return c.text("", 200);
});

app.post("/todos/:id/subtasks/:subtaskId/delete", requireAuth, async (c) => {
  const user = c.get("user");

  function renderNotFound() {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  const todoId = parseNumericId(c.req.param("id") ?? "");
  const subtaskId = parseNumericId(c.req.param("subtaskId") ?? "");
  const subtask =
    subtaskId === null
      ? null
      : await getSubtaskForUser(env.DB, subtaskId, Number(user.id));
  if (todoId === null || !subtask || subtask.todoId !== todoId) {
    return renderNotFound();
  }

  const deleted = await deleteSubtask(env.DB, subtask.id, Number(user.id));
  if (!deleted) {
    return renderNotFound();
  }

  const subtasks = await listSubtasks(env.DB, todoId, Number(user.id));
  return c.html(<TodoEditSubtaskList todoId={todoId} subtasks={subtasks} />);
});

app.post("/todos/:id/subtasks", requireAuth, async (c) => {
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

  const body = await c.req.parseBody({ all: true });
  const validated = validateSubtaskTitle(body.title);
  let subtaskError: string | undefined;
  let subtaskTitleValue: string | undefined;
  if ("error" in validated) {
    subtaskError = validated.error;
    subtaskTitleValue = validated.titleValue;
  } else {
    await createSubtask(env.DB, todo.id, Number(user.id), validated.data.title);
  }
  const subtasks = await listSubtasks(env.DB, todo.id, Number(user.id));
  return c.html(
    <TodoEditSubtaskSection
      todoId={todo.id}
      subtasks={subtasks}
      subtaskError={subtaskError}
      subtaskTitleValue={subtaskTitleValue}
    />,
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

  const { todos, completedTotal } = await listTodosForDisplay(env.DB, list.id);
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
      completedTotal={completedTotal}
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
    const { todos, completedTotal } = await listTodosForDisplay(
      env.DB,
      currentList.id,
    );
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
        completedTotal={completedTotal}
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
    const { todos, completedTotal } = await listTodosForDisplay(
      env.DB,
      list.id,
    );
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
        completedTotal={completedTotal}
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

  return c.redirect("/");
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
    const { todos, completedTotal } = await listTodosForDisplay(
      env.DB,
      list.id,
    );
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
        completedTotal={completedTotal}
        lists={lists}
        currentList={list}
        listError="デフォルトのリストはアーカイブできません"
        listNameValue={list.name}
      />,
    );
  }

  if (list.isArchived) {
    return c.redirect(`/lists/${list.id}`);
  }

  const archived = await archiveListForUser(env.DB, list.id, Number(user.id));
  if (!archived) {
    c.status(404);
    return c.render(<TodoNotFoundPage />);
  }

  return c.redirect(`/lists/${list.id}`);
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
    const { todos, completedTotal } = await listTodosForDisplay(
      env.DB,
      list.id,
    );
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
        completedTotal={completedTotal}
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

  const { todos, completedTotal, counts, lists } = await loadTodosForList(
    Number(user.id),
    true,
  );

  return c.render(
    <TodoPage
      todos={todos}
      counts={counts}
      returnTo="/"
      completedTotal={completedTotal}
      lists={lists}
    />,
  );
});

app.get("/all", requireAuth, async (c) => {
  const user = c.get("user");

  const { todos, completedTotal, counts, lists } = await loadTodosForList(
    Number(user.id),
    false,
  );

  return c.render(
    <TodoPage
      todos={todos}
      counts={counts}
      returnTo="/all"
      completedTotal={completedTotal}
      lists={lists}
    />,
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

  if ("error" in validated) {
    const { todos, completedTotal } =
      listId === null
        ? await listTodosForUserForDisplay(
            env.DB,
            Number(user.id),
            returnTo === "/"
              ? { focusDate: todayDateString(new Date()) }
              : undefined,
          )
        : await listTodosForDisplay(env.DB, targetList.id);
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
        completedTotal={completedTotal}
        lists={lists}
        currentList={listId === null ? undefined : targetList}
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
