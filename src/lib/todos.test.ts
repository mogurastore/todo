import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import * as schema from "../../auth-schema";
import { createListWithUser } from "../test/session";
import { archiveListForUser, createListForUser } from "./lists";
import { createSubtask, listSubtasks } from "./subtasks";
import {
  createTodo,
  getTodoForUser,
  listTodos,
  listTodosForUser,
  moveTodoToTop,
  reorderTodo,
  saveTodoEdit,
  setTodoDone,
  setTodoFocusDate,
  type TodoEditSubtaskUpdate,
  todayDateString,
  updateTodo,
  validateTodoForm,
} from "./todos";

function todoEditInput(
  overrides: {
    title?: string;
    memo?: string | null;
    dueDate?: string | null;
    focusDate?: string | null;
    recurrenceInterval?: number | null;
    recurrenceUnit?: string | null;
    recurrenceWeekdays?: number | null;
    subtaskUpdates?: TodoEditSubtaskUpdate[];
    subtaskCreates?: { title: string }[];
    targetListId?: number | null;
  } = {},
) {
  return {
    title: "edited",
    memo: null,
    dueDate: null,
    focusDate: null,
    recurrenceInterval: null,
    recurrenceUnit: null,
    recurrenceWeekdays: null,
    subtaskUpdates: [],
    subtaskCreates: [],
    ...overrides,
  };
}

describe("createTodo position", () => {
  it("assigns the first key to the first todo", async () => {
    const list = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "first");
    expect(todo.position).toBe("a0");
  });

  it("assigns decreasing keys to sequential todos", async () => {
    const list = await createListWithUser();
    const first = await createTodo(env.DB, list.id, "first");
    const second = await createTodo(env.DB, list.id, "second");
    const third = await createTodo(env.DB, list.id, "third");
    const firstPosition = first.position;
    const secondPosition = second.position;
    const thirdPosition = third.position;
    if (!firstPosition || !secondPosition || !thirdPosition) {
      throw new Error("position is null");
    }
    expect(secondPosition < firstPosition).toBe(true);
    expect(thirdPosition < secondPosition).toBe(true);
  });
});
describe("listTodos order", () => {
  it("returns newest todos first", async () => {
    const list = await createListWithUser();
    await createTodo(env.DB, list.id, "first");
    await createTodo(env.DB, list.id, "second");
    await createTodo(env.DB, list.id, "third");
    const todos = await listTodos(env.DB, list.id);
    expect(todos.map((todo) => todo.title)).toEqual([
      "third",
      "second",
      "first",
    ]);
  });
});
describe("validateTodoForm dueDate", () => {
  it("accepts an empty due date as none", async () => {
    const list = await createListWithUser();
    const validated = validateTodoForm({ title: "no due", dueDate: "" });
    expect(validated).toEqual({
      data: {
        title: "no due",
        memo: null,
        dueDate: null,
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
        recurrenceWeekdays: null,
      },
    });
    const created = await createTodo(env.DB, list.id, "no due");
    expect(created.dueDate).toBeNull();
  });

  it("updates and clears the due date", async () => {
    const list = await createListWithUser();
    const userId = list.userId;
    const created = await createTodo(env.DB, list.id, "with due");
    const updated = await updateTodo(env.DB, created.id, userId, {
      title: "with due",
      memo: null,
      dueDate: "2026-12-10",
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    });
    expect(updated?.dueDate).toBe("2026-12-10");
    const fetched = await getTodoForUser(env.DB, created.id, userId);
    expect(fetched?.dueDate).toBe("2026-12-10");
    const cleared = await updateTodo(env.DB, created.id, userId, {
      title: "with due",
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    });
    expect(cleared?.dueDate).toBeNull();
  });
});
describe("updateTodo focusDate", () => {
  it("saves and clears the focus date", async () => {
    const list = await createListWithUser();
    const userId = list.userId;
    const created = await createTodo(env.DB, list.id, "focus me");
    expect(created.focusDate).toBeNull();
    const updated = await updateTodo(env.DB, created.id, userId, {
      title: "focus me",
      memo: null,
      dueDate: null,
      focusDate: "2026-12-06",
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    });
    expect(updated?.focusDate).toBe("2026-12-06");
    const cleared = await updateTodo(env.DB, created.id, userId, {
      title: "focus me",
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    });
    expect(cleared?.focusDate).toBeNull();
  });
});
describe("setTodoDone", () => {
  it("marks a todo as done and back to not done", async () => {
    const list = await createListWithUser();
    const created = await createTodo(env.DB, list.id, "toggle me");
    expect(created.isDone).toBe(false);
    const done = await setTodoDone(env.DB, created.id, list.userId, true);
    expect(done?.isDone).toBe(true);
    const fetched = await getTodoForUser(env.DB, created.id, list.userId);
    expect(fetched?.isDone).toBe(true);
    const undone = await setTodoDone(env.DB, created.id, list.userId, false);
    expect(undone?.isDone).toBe(false);
  });

  it("returns null for another users todo", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const created = await createTodo(env.DB, list.id, "mine");
    const result = await setTodoDone(env.DB, created.id, other.userId, true);
    expect(result).toBeNull();
    const fetched = await getTodoForUser(env.DB, created.id, list.userId);
    expect(fetched?.isDone).toBe(false);
  });
});
describe("setTodoFocusDate", () => {
  it("sets and clears the focus date", async () => {
    const list = await createListWithUser();
    const created = await createTodo(env.DB, list.id, "focus toggle");
    expect(created.focusDate).toBeNull();
    const focused = await setTodoFocusDate(
      env.DB,
      created.id,
      list.userId,
      "2026-12-06",
    );
    expect(focused?.focusDate).toBe("2026-12-06");
    const fetched = await getTodoForUser(env.DB, created.id, list.userId);
    expect(fetched?.focusDate).toBe("2026-12-06");
    const cleared = await setTodoFocusDate(
      env.DB,
      created.id,
      list.userId,
      null,
    );
    expect(cleared?.focusDate).toBeNull();
  });

  it("returns null for another users todo", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const created = await createTodo(env.DB, list.id, "mine focus");
    const result = await setTodoFocusDate(
      env.DB,
      created.id,
      other.userId,
      "2026-12-06",
    );
    expect(result).toBeNull();
    const fetched = await getTodoForUser(env.DB, created.id, list.userId);
    expect(fetched?.focusDate).toBeNull();
  });
});
describe("validateTodoForm memo", () => {
  it("saves and clears the memo", async () => {
    const list = await createListWithUser();
    const userId = list.userId;
    const created = await createTodo(env.DB, list.id, "memo me");
    expect(created.memo).toBeNull();
    const updated = await updateTodo(env.DB, created.id, userId, {
      title: "memo me",
      memo: "one\ntwo",
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    });
    expect(updated?.memo).toBe("one\ntwo");
    const fetched = await getTodoForUser(env.DB, created.id, userId);
    expect(fetched?.memo).toBe("one\ntwo");
    const cleared = await updateTodo(env.DB, created.id, userId, {
      title: "memo me",
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    });
    expect(cleared?.memo).toBeNull();
  });
});
describe("validateTodoForm recurrence", () => {
  it("saves and clears the recurrence setting", async () => {
    const list = await createListWithUser();
    const userId = list.userId;
    const created = await createTodo(env.DB, list.id, "recurrence me");
    expect(created.recurrenceInterval).toBeNull();
    expect(created.recurrenceUnit).toBeNull();
    const updated = await updateTodo(env.DB, created.id, userId, {
      title: "recurrence me",
      memo: null,
      dueDate: "2026-12-10",
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: "week",
      recurrenceWeekdays: null,
    });
    expect(updated?.recurrenceInterval).toBe(1);
    expect(updated?.recurrenceUnit).toBe("week");
    const fetched = await getTodoForUser(env.DB, created.id, userId);
    expect(fetched?.recurrenceInterval).toBe(1);
    expect(fetched?.recurrenceUnit).toBe("week");
    const cleared = await updateTodo(env.DB, created.id, userId, {
      title: "recurrence me",
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    });
    expect(cleared?.recurrenceInterval).toBeNull();
    expect(cleared?.recurrenceUnit).toBeNull();
  });
});
describe("setTodoDone recurrence", () => {
  it("spawns the next todo on check", async () => {
    const list = await createListWithUser();
    const created = await createTodo(
      env.DB,
      list.id,
      `repeat ${crypto.randomUUID()}`,
    );
    await updateTodo(env.DB, created.id, list.userId, {
      title: created.title,
      memo: "keep me",
      dueDate: "2026-12-10",
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: "week",
      recurrenceWeekdays: null,
    });
    const done = await setTodoDone(env.DB, created.id, list.userId, true);
    expect(done?.isDone).toBe(true);

    const todos = await listTodos(env.DB, list.id);
    const spawned = todos.filter((todo) => todo.spawnedFromId === created.id);
    expect(spawned).toHaveLength(1);
    expect(spawned[0].title).toBe(created.title);
    expect(spawned[0].memo).toBe("keep me");
    expect(spawned[0].dueDate).toBe("2026-12-17");
    expect(spawned[0].isDone).toBe(false);
    expect(spawned[0].focusDate).toBeNull();
    expect(spawned[0].recurrenceInterval).toBe(1);
    expect(spawned[0].recurrenceUnit).toBe("week");
  });

  it("spawns the next selected weekday for weekly recurrence", async () => {
    const list = await createListWithUser();
    const created = await createTodo(
      env.DB,
      list.id,
      `repeat weekdays ${crypto.randomUUID()}`,
    );
    await updateTodo(env.DB, created.id, list.userId, {
      title: created.title,
      memo: null,
      dueDate: "2026-12-14",
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: "week",
      recurrenceWeekdays: 42,
    });
    await setTodoDone(env.DB, created.id, list.userId, true);

    const todos = await listTodos(env.DB, list.id);
    const spawned = todos.filter((todo) => todo.spawnedFromId === created.id);
    expect(spawned).toHaveLength(1);
    expect(spawned[0].dueDate).toBe("2026-12-16");
    expect(spawned[0].recurrenceWeekdays).toBe(42);
  });

  it("does not spawn twice on re-check", async () => {
    const list = await createListWithUser();
    const created = await createTodo(
      env.DB,
      list.id,
      `repeat twice ${crypto.randomUUID()}`,
    );
    await updateTodo(env.DB, created.id, list.userId, {
      title: created.title,
      memo: null,
      dueDate: "2026-12-10",
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: "day",
      recurrenceWeekdays: null,
    });
    await setTodoDone(env.DB, created.id, list.userId, true);
    await setTodoDone(env.DB, created.id, list.userId, false);
    await setTodoDone(env.DB, created.id, list.userId, true);
    await setTodoDone(env.DB, created.id, list.userId, false);
    await setTodoDone(env.DB, created.id, list.userId, true);

    const todos = await listTodos(env.DB, list.id);
    expect(
      todos.filter((todo) => todo.spawnedFromId === created.id),
    ).toHaveLength(1);
  });

  it("keeps the spawned todo on uncheck", async () => {
    const list = await createListWithUser();
    const created = await createTodo(
      env.DB,
      list.id,
      `repeat undo ${crypto.randomUUID()}`,
    );
    await updateTodo(env.DB, created.id, list.userId, {
      title: created.title,
      memo: null,
      dueDate: "2026-12-10",
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: "day",
      recurrenceWeekdays: null,
    });
    await setTodoDone(env.DB, created.id, list.userId, true);
    let todos = await listTodos(env.DB, list.id);
    expect(
      todos.filter((todo) => todo.spawnedFromId === created.id),
    ).toHaveLength(1);

    await setTodoDone(env.DB, created.id, list.userId, false);
    todos = await listTodos(env.DB, list.id);
    expect(
      todos.filter((todo) => todo.spawnedFromId === created.id),
    ).toHaveLength(1);
  });

  it("does not spawn without a due date or recurrence", async () => {
    const list = await createListWithUser();
    const plain = await createTodo(
      env.DB,
      list.id,
      `plain ${crypto.randomUUID()}`,
    );
    await setTodoDone(env.DB, plain.id, list.userId, true);
    let todos = await listTodos(env.DB, list.id);
    expect(
      todos.filter((todo) => todo.spawnedFromId === plain.id),
    ).toHaveLength(0);

    const noDue = await createTodo(
      env.DB,
      list.id,
      `no due ${crypto.randomUUID()}`,
    );
    await updateTodo(env.DB, noDue.id, list.userId, {
      title: noDue.title,
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    });
    await setTodoDone(env.DB, noDue.id, list.userId, true);
    todos = await listTodos(env.DB, list.id);
    expect(
      todos.filter((todo) => todo.spawnedFromId === noDue.id),
    ).toHaveLength(0);
  });
});
describe("listTodosForUser", () => {
  it("returns todos across all lists of the user", async () => {
    const list = await createListWithUser();
    const orm = drizzle(env.DB, { schema });
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: list.userId,
        name: "second",
        isDefault: false,
        position: "a1",
      })
      .returning();
    await createTodo(env.DB, list.id, "from-default");
    await createTodo(env.DB, second.id, "from-second");
    const todos = await listTodosForUser(env.DB, list.userId);
    expect(todos.map((todo) => todo.title).sort()).toEqual([
      "from-default",
      "from-second",
    ]);
  });

  it("filters by focusDate across lists", async () => {
    const list = await createListWithUser();
    const orm = drizzle(env.DB, { schema });
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: list.userId,
        name: "second-focus",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const today = todayDateString(new Date());
    await createTodo(env.DB, list.id, "focus-default", today);
    await createTodo(env.DB, second.id, "plain-second");
    const todos = await listTodosForUser(env.DB, list.userId, {
      focusDate: today,
    });
    expect(todos.map((todo) => todo.title)).toEqual(["focus-default"]);
  });

  it("orders by todo position across lists regardless of list position", async () => {
    const list = await createListWithUser();
    const orm = drizzle(env.DB, { schema });
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: list.userId,
        name: "second-order",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const [third] = await orm
      .insert(schema.list)
      .values({
        userId: list.userId,
        name: "third-order",
        isDefault: false,
        position: "a2",
      })
      .returning();
    await createTodo(env.DB, list.id, "default-first-created");
    await createTodo(env.DB, list.id, "default-second-created");
    await createTodo(env.DB, second.id, "second-first-created");
    await createTodo(env.DB, second.id, "second-second-created");
    await createTodo(env.DB, third.id, "third-first-created");
    await createTodo(env.DB, third.id, "third-second-created");

    const todos = await listTodosForUser(env.DB, list.userId);
    expect(todos.map((todo) => todo.title)).toEqual([
      "default-second-created",
      "second-second-created",
      "third-second-created",
      "default-first-created",
      "second-first-created",
      "third-first-created",
    ]);
  });
});
describe("moveTodoToTop", () => {
  it("moves a todo to the top of its list", async () => {
    const list = await createListWithUser();
    const first = await createTodo(env.DB, list.id, "first");
    await createTodo(env.DB, list.id, "second");
    const third = await createTodo(env.DB, list.id, "third");
    const moved = await moveTodoToTop(env.DB, first.id, list.userId, {
      kind: "list",
      listId: list.id,
    });
    expect(moved?.id).toBe(first.id);
    const movedPosition = moved?.position;
    const thirdPosition = third.position;
    if (!movedPosition || !thirdPosition) {
      throw new Error("position is null");
    }
    expect(movedPosition < thirdPosition).toBe(true);
    const fetched = await getTodoForUser(env.DB, first.id, list.userId);
    expect(fetched?.position).toBe(moved?.position);
    const todos = await listTodos(env.DB, list.id);
    expect(todos.map((todo) => todo.title)).toEqual([
      "first",
      "third",
      "second",
    ]);
  });

  it("keeps the position of a todo already at the top", async () => {
    const list = await createListWithUser();
    await createTodo(env.DB, list.id, "older");
    const top = await createTodo(env.DB, list.id, "top");
    const moved = await moveTodoToTop(env.DB, top.id, list.userId, {
      kind: "list",
      listId: list.id,
    });
    expect(moved?.position).toBe(top.position);
    const todos = await listTodos(env.DB, list.id);
    expect(todos.map((todo) => todo.title)).toEqual(["top", "older"]);
    expect(todos[0].position).toBe(top.position);
  });

  it("keeps the position of the only todo in a list", async () => {
    const list = await createListWithUser();
    const only = await createTodo(env.DB, list.id, "only");
    const moved = await moveTodoToTop(env.DB, only.id, list.userId, {
      kind: "list",
      listId: list.id,
    });
    expect(moved?.position).toBe("a0");
    expect((await listTodos(env.DB, list.id)).map((todo) => todo.id)).toEqual([
      only.id,
    ]);
  });

  it("returns null for another users todo and leaves the order unchanged", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const older = await createTodo(env.DB, list.id, "older");
    const top = await createTodo(env.DB, list.id, "top");
    expect(
      await moveTodoToTop(env.DB, older.id, other.userId, {
        kind: "list",
        listId: list.id,
      }),
    ).toBeNull();
    const todos = await listTodos(env.DB, list.id);
    expect(todos.map((todo) => todo.title)).toEqual(["top", "older"]);
    expect(todos[0].position).toBe(top.position);
    expect(todos[1].position).toBe(older.position);
  });

  it("returns null for an unknown todo", async () => {
    const list = await createListWithUser();
    expect(
      await moveTodoToTop(env.DB, 999999999, list.userId, {
        kind: "list",
        listId: list.id,
      }),
    ).toBeNull();
  });

  it("moves a completed todo to the top of the completed section", async () => {
    const list = await createListWithUser();
    const done2 = await createTodo(env.DB, list.id, "done2");
    await createTodo(env.DB, list.id, "active2");
    const done1 = await createTodo(env.DB, list.id, "done1");
    await createTodo(env.DB, list.id, "active1");
    await setTodoDone(env.DB, done1.id, list.userId, true);
    await setTodoDone(env.DB, done2.id, list.userId, true);

    const moved = await moveTodoToTop(env.DB, done2.id, list.userId, {
      kind: "list",
      listId: list.id,
    });

    expect(moved?.id).toBe(done2.id);
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["active1", "done2", "done1", "active2"]);
  });

  it("keeps the position of a completed todo already at the top of its section", async () => {
    const list = await createListWithUser();
    await createTodo(env.DB, list.id, "active2");
    const done1 = await createTodo(env.DB, list.id, "done1");
    await createTodo(env.DB, list.id, "active1");
    await setTodoDone(env.DB, done1.id, list.userId, true);
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["active1", "done1", "active2"]);

    const moved = await moveTodoToTop(env.DB, done1.id, list.userId, {
      kind: "list",
      listId: list.id,
    });

    expect(moved?.position).toBe(done1.position);
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["active1", "done1", "active2"]);
  });
});
describe("reorderTodo", () => {
  it("inserts a todo before the anchor todo in list scope", async () => {
    const list = await createListWithUser();
    const third = await createTodo(env.DB, list.id, "third");
    await createTodo(env.DB, list.id, "second");
    const first = await createTodo(env.DB, list.id, "first");

    const result = await reorderTodo(env.DB, third.id, list.userId, {
      anchorId: first.id,
      direction: "before",
      scope: { kind: "list", listId: list.id },
      section: "active",
    });

    expect(result.status).toBe("ok");
    const todos = await listTodos(env.DB, list.id);
    expect(todos.map((todo) => todo.title)).toEqual([
      "third",
      "first",
      "second",
    ]);
    const moved = todos[0];
    expect(moved.listId).toBe(list.id);
    expect(moved.isDone).toBe(false);
  });

  it("inserts a todo after the anchor todo", async () => {
    const list = await createListWithUser();
    await createTodo(env.DB, list.id, "third");
    const second = await createTodo(env.DB, list.id, "second");
    const first = await createTodo(env.DB, list.id, "first");

    const result = await reorderTodo(env.DB, first.id, list.userId, {
      anchorId: second.id,
      direction: "after",
      scope: { kind: "list", listId: list.id },
      section: "active",
    });

    expect(result.status).toBe("ok");
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["second", "first", "third"]);
  });

  it("moves a todo after the last todo in the whole scope", async () => {
    const list = await createListWithUser();
    const third = await createTodo(env.DB, list.id, "third");
    await createTodo(env.DB, list.id, "second");
    const first = await createTodo(env.DB, list.id, "first");

    const result = await reorderTodo(env.DB, first.id, list.userId, {
      anchorId: third.id,
      direction: "after",
      scope: { kind: "list", listId: list.id },
      section: "active",
    });

    expect(result.status).toBe("ok");
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["second", "third", "first"]);
  });

  it("moves a todo to the end of its section without passing the next section todo overall", async () => {
    const list = await createListWithUser();
    const done2 = await createTodo(env.DB, list.id, "done2");
    const active3 = await createTodo(env.DB, list.id, "active3");
    await createTodo(env.DB, list.id, "active2");
    const done1 = await createTodo(env.DB, list.id, "done1");
    const active1 = await createTodo(env.DB, list.id, "active1");
    await setTodoDone(env.DB, done1.id, list.userId, true);
    await setTodoDone(env.DB, done2.id, list.userId, true);
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["active1", "done1", "active2", "active3", "done2"]);

    const result = await reorderTodo(env.DB, active1.id, list.userId, {
      anchorId: active3.id,
      direction: "after",
      scope: { kind: "list", listId: list.id },
      section: "active",
    });

    expect(result.status).toBe("ok");
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["done1", "active2", "active3", "active1", "done2"]);
  });

  it("moves a completed todo to the head of the completed section", async () => {
    const list = await createListWithUser();
    const done2 = await createTodo(env.DB, list.id, "done2");
    await createTodo(env.DB, list.id, "active2");
    const done1 = await createTodo(env.DB, list.id, "done1");
    await createTodo(env.DB, list.id, "active1");
    await setTodoDone(env.DB, done1.id, list.userId, true);
    await setTodoDone(env.DB, done2.id, list.userId, true);

    const result = await reorderTodo(env.DB, done2.id, list.userId, {
      anchorId: done1.id,
      direction: "before",
      scope: { kind: "list", listId: list.id },
      section: "completed",
    });

    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.todo.isDone).toBe(true);
    }
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["active1", "done2", "done1", "active2"]);
  });

  it("keeps the position when the todo is already at the target position", async () => {
    const list = await createListWithUser();
    await createTodo(env.DB, list.id, "third");
    const second = await createTodo(env.DB, list.id, "second");
    const first = await createTodo(env.DB, list.id, "first");

    const result = await reorderTodo(env.DB, second.id, list.userId, {
      anchorId: first.id,
      direction: "after",
      scope: { kind: "list", listId: list.id },
      section: "active",
    });

    expect(result.status).toBe("ok");
    const todos = await listTodos(env.DB, list.id);
    expect(todos.map((todo) => todo.title)).toEqual([
      "first",
      "second",
      "third",
    ]);
    expect(todos[1].position).toBe(second.position);
  });

  it("keeps the position when the anchor is the todo itself", async () => {
    const list = await createListWithUser();
    await createTodo(env.DB, list.id, "second");
    const first = await createTodo(env.DB, list.id, "first");

    const result = await reorderTodo(env.DB, first.id, list.userId, {
      anchorId: first.id,
      direction: "before",
      scope: { kind: "list", listId: list.id },
      section: "active",
    });

    expect(result.status).toBe("ok");
    const todos = await listTodos(env.DB, list.id);
    expect(todos.map((todo) => todo.title)).toEqual(["first", "second"]);
    expect(todos[0].position).toBe(first.position);
  });

  it("accepts reordering the only todo in a scope", async () => {
    const list = await createListWithUser();
    const only = await createTodo(env.DB, list.id, "only");

    const result = await reorderTodo(env.DB, only.id, list.userId, {
      anchorId: only.id,
      direction: "after",
      scope: { kind: "list", listId: list.id },
      section: "active",
    });

    expect(result.status).toBe("ok");
    const todos = await listTodos(env.DB, list.id);
    expect(todos.map((todo) => todo.id)).toEqual([only.id]);
    expect(todos[0].position).toBe(only.position);
  });

  it("returns invalid when the anchor is in a different section", async () => {
    const list = await createListWithUser();
    const done = await createTodo(env.DB, list.id, "done");
    const active = await createTodo(env.DB, list.id, "active");
    await setTodoDone(env.DB, done.id, list.userId, true);

    const result = await reorderTodo(env.DB, active.id, list.userId, {
      anchorId: done.id,
      direction: "before",
      scope: { kind: "list", listId: list.id },
      section: "active",
    });

    expect(result.status).toBe("invalid");
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["active", "done"]);
  });

  it("returns invalid when the section does not match the todo state", async () => {
    const list = await createListWithUser();
    const second = await createTodo(env.DB, list.id, "second");
    const first = await createTodo(env.DB, list.id, "first");

    const result = await reorderTodo(env.DB, first.id, list.userId, {
      anchorId: second.id,
      direction: "after",
      scope: { kind: "list", listId: list.id },
      section: "completed",
    });

    expect(result.status).toBe("invalid");
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["first", "second"]);
  });

  it("returns invalid when the anchor is outside list scope", async () => {
    const list = await createListWithUser();
    const otherList = await createListForUser(env.DB, list.userId, "other");
    const outside = await createTodo(env.DB, otherList.id, "outside");
    await createTodo(env.DB, list.id, "second");
    const first = await createTodo(env.DB, list.id, "first");

    const result = await reorderTodo(env.DB, first.id, list.userId, {
      anchorId: outside.id,
      direction: "after",
      scope: { kind: "list", listId: list.id },
      section: "active",
    });

    expect(result.status).toBe("invalid");
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["first", "second"]);
  });

  it("returns not-found for another users todo", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const first = await createTodo(env.DB, list.id, "first");

    const result = await reorderTodo(env.DB, first.id, other.userId, {
      anchorId: first.id,
      direction: "after",
      scope: { kind: "list", listId: list.id },
      section: "active",
    });

    expect(result.status).toBe("not-found");
  });

  it("returns invalid when the anchor belongs to another user", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const foreign = await createTodo(env.DB, other.id, "foreign");
    await createTodo(env.DB, list.id, "second");
    const first = await createTodo(env.DB, list.id, "first");

    const result = await reorderTodo(env.DB, first.id, list.userId, {
      anchorId: foreign.id,
      direction: "before",
      scope: { kind: "all" },
      section: "active",
    });

    expect(result.status).toBe("invalid");
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["first", "second"]);
  });

  it("reorders across lists in all scope without changing list membership", async () => {
    const list = await createListWithUser();
    const orm = drizzle(env.DB, { schema });
    const [secondList] = await orm
      .insert(schema.list)
      .values({
        userId: list.userId,
        name: "reorder-second",
        isDefault: false,
        position: "a1",
      })
      .returning();
    await createTodo(env.DB, list.id, "a-first-created");
    const aSecond = await createTodo(env.DB, list.id, "a-second-created");
    const bFirst = await createTodo(env.DB, secondList.id, "b-first-created");
    await createTodo(env.DB, secondList.id, "b-second-created");
    expect(
      (await listTodosForUser(env.DB, list.userId)).map((todo) => todo.title),
    ).toEqual([
      "a-second-created",
      "b-second-created",
      "a-first-created",
      "b-first-created",
    ]);

    const result = await reorderTodo(env.DB, bFirst.id, list.userId, {
      anchorId: aSecond.id,
      direction: "before",
      scope: { kind: "all" },
      section: "active",
    });

    expect(result.status).toBe("ok");
    expect(
      (await listTodosForUser(env.DB, list.userId)).map((todo) => todo.title),
    ).toEqual([
      "b-first-created",
      "a-second-created",
      "b-second-created",
      "a-first-created",
    ]);
    expect((await getTodoForUser(env.DB, bFirst.id, list.userId))?.listId).toBe(
      secondList.id,
    );
    expect(
      (await listTodos(env.DB, secondList.id)).map((todo) => todo.title),
    ).toEqual(["b-first-created", "b-second-created"]);
  });

  it("reorders within focusDate scope", async () => {
    const list = await createListWithUser();
    const today = todayDateString(new Date());
    const today2 = await createTodo(env.DB, list.id, "today2", today);
    await createTodo(env.DB, list.id, "plain");
    const today1 = await createTodo(env.DB, list.id, "today1", today);
    expect(
      (await listTodosForUser(env.DB, list.userId, { focusDate: today })).map(
        (todo) => todo.title,
      ),
    ).toEqual(["today1", "today2"]);

    const result = await reorderTodo(env.DB, today2.id, list.userId, {
      anchorId: today1.id,
      direction: "before",
      scope: { kind: "focusDate", focusDate: today },
      section: "active",
    });

    expect(result.status).toBe("ok");
    expect(
      (await listTodosForUser(env.DB, list.userId, { focusDate: today })).map(
        (todo) => todo.title,
      ),
    ).toEqual(["today2", "today1"]);
    expect(
      (await listTodos(env.DB, list.id)).map((todo) => todo.title),
    ).toEqual(["today2", "today1", "plain"]);
  });

  it("returns invalid when the anchor is outside focusDate scope", async () => {
    const list = await createListWithUser();
    const today = todayDateString(new Date());
    const today2 = await createTodo(env.DB, list.id, "today2", today);
    const plain = await createTodo(env.DB, list.id, "plain");
    await createTodo(env.DB, list.id, "today1", today);

    const result = await reorderTodo(env.DB, today2.id, list.userId, {
      anchorId: plain.id,
      direction: "before",
      scope: { kind: "focusDate", focusDate: today },
      section: "active",
    });

    expect(result.status).toBe("invalid");
    expect(
      (await listTodosForUser(env.DB, list.userId, { focusDate: today })).map(
        (todo) => todo.title,
      ),
    ).toEqual(["today1", "today2"]);
  });

  it("returns invalid in all scope when the todo belongs to an archived list", async () => {
    const list = await createListWithUser();
    const archived = await createListForUser(
      env.DB,
      list.userId,
      "archived-reorder",
    );
    await createTodo(env.DB, archived.id, "second");
    const first = await createTodo(env.DB, archived.id, "first");
    const secondId = (await listTodos(env.DB, archived.id))[1].id;
    await archiveListForUser(env.DB, archived.id, list.userId);

    const result = await reorderTodo(env.DB, first.id, list.userId, {
      anchorId: secondId,
      direction: "after",
      scope: { kind: "all" },
      section: "active",
    });

    expect(result.status).toBe("invalid");
    expect(
      (await listTodos(env.DB, archived.id)).map((todo) => todo.title),
    ).toEqual(["first", "second"]);
  });

  it("rebalances positions when the insertion neighbors share a position", async () => {
    const list = await createListWithUser();
    const orm = drizzle(env.DB, { schema });
    const rows = await orm
      .insert(schema.todo)
      .values([
        { listId: list.id, title: "w", position: "a0" },
        { listId: list.id, title: "x", position: "a1" },
        { listId: list.id, title: "y", position: "a1" },
        { listId: list.id, title: "z", position: "a2" },
      ])
      .returning();
    const y = rows[2];
    const z = rows[3];

    const result = await reorderTodo(env.DB, z.id, list.userId, {
      anchorId: y.id,
      direction: "before",
      scope: { kind: "list", listId: list.id },
      section: "active",
    });

    expect(result.status).toBe("ok");
    const todos = await listTodos(env.DB, list.id);
    expect(todos.map((todo) => todo.title)).toEqual(["w", "x", "z", "y"]);
    expect(
      todos.map((todo) => todo.title).filter((title) => title !== "z"),
    ).toEqual(["w", "x", "y"]);
    for (let i = 1; i < todos.length; i++) {
      expect(todos[i].position > todos[i - 1].position).toBe(true);
    }
  });

  it("rebalances only the shared-position cluster in focusDate scope", async () => {
    const list = await createListWithUser();
    const today = todayDateString(new Date());
    const orm = drizzle(env.DB, { schema });
    const rows = await orm
      .insert(schema.todo)
      .values([
        { listId: list.id, title: "plain1", position: "a0" },
        { listId: list.id, title: "today0", position: "a0", focusDate: today },
        { listId: list.id, title: "today1", position: "a1", focusDate: today },
        { listId: list.id, title: "today2", position: "a1", focusDate: today },
        { listId: list.id, title: "plain2", position: "a2" },
        { listId: list.id, title: "today3", position: "a3", focusDate: today },
      ])
      .returning();
    const today2 = rows[3];
    const today3 = rows[5];

    const result = await reorderTodo(env.DB, today3.id, list.userId, {
      anchorId: today2.id,
      direction: "before",
      scope: { kind: "focusDate", focusDate: today },
      section: "active",
    });

    expect(result.status).toBe("ok");
    expect(
      (await listTodosForUser(env.DB, list.userId, { focusDate: today })).map(
        (todo) => todo.title,
      ),
    ).toEqual(["today0", "today1", "today3", "today2"]);
    const overall = (await listTodos(env.DB, list.id)).map(
      (todo) => todo.title,
    );
    expect(overall).toEqual([
      "plain1",
      "today0",
      "today1",
      "today3",
      "today2",
      "plain2",
    ]);
    expect(overall.filter((title) => title !== "today3")).toEqual([
      "plain1",
      "today0",
      "today1",
      "today2",
      "plain2",
    ]);
  });
});
describe("saveTodoEdit", () => {
  it("updates the todo fields and keeps the list and position", async () => {
    const list = await createListWithUser();
    const created = await createTodo(env.DB, list.id, "before");
    const saved = await saveTodoEdit(
      env.DB,
      created.id,
      list.userId,
      todoEditInput({
        title: "after",
        memo: "one\ntwo",
        dueDate: "2026-12-10",
        focusDate: "2026-12-06",
        recurrenceInterval: 1,
        recurrenceUnit: "week",
        recurrenceWeekdays: 42,
      }),
    );
    expect(saved?.title).toBe("after");
    expect(saved?.memo).toBe("one\ntwo");
    expect(saved?.dueDate).toBe("2026-12-10");
    expect(saved?.focusDate).toBe("2026-12-06");
    expect(saved?.recurrenceInterval).toBe(1);
    expect(saved?.recurrenceUnit).toBe("week");
    expect(saved?.recurrenceWeekdays).toBe(42);
    expect(saved?.listId).toBe(list.id);
    expect(saved?.position).toBe(created.position);
    const fetched = await getTodoForUser(env.DB, created.id, list.userId);
    expect(fetched?.title).toBe("after");
    expect(fetched?.memo).toBe("one\ntwo");
  });

  it("applies subtask renames, toggles and destroys and prepends creates in order", async () => {
    const list = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "parent");
    const keep = await createSubtask(env.DB, todo.id, list.userId, "keep-old");
    const remove = await createSubtask(
      env.DB,
      todo.id,
      list.userId,
      "remove-me",
    );
    const saved = await saveTodoEdit(
      env.DB,
      todo.id,
      list.userId,
      todoEditInput({
        title: todo.title,
        subtaskUpdates: [
          { id: keep.id, title: "keep-renamed", isDone: true, destroy: false },
          { id: remove.id, title: remove.title, isDone: false, destroy: true },
        ],
        subtaskCreates: [{ title: "new1" }, { title: "new2" }],
      }),
    );
    expect(saved?.id).toBe(todo.id);
    const subtasks = await listSubtasks(env.DB, todo.id, list.userId);
    expect(subtasks.map((subtask) => subtask.title)).toEqual([
      "new1",
      "new2",
      "keep-renamed",
    ]);
    expect(subtasks[2].isDone).toBe(true);
    expect(subtasks[0].isDone).toBe(false);
    expect(subtasks[1].isDone).toBe(false);
  });

  it("creates subtasks on a todo that has none yet, in input order", async () => {
    const list = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "parent");
    const saved = await saveTodoEdit(
      env.DB,
      todo.id,
      list.userId,
      todoEditInput({
        title: todo.title,
        subtaskCreates: [{ title: "new1" }, { title: "new2" }],
      }),
    );
    expect(saved?.id).toBe(todo.id);
    const subtasks = await listSubtasks(env.DB, todo.id, list.userId);
    expect(subtasks.map((subtask) => subtask.title)).toEqual(["new1", "new2"]);
    expect(subtasks.every((subtask) => subtask.isDone === false)).toBe(true);
  });

  it("moves the todo to the top of the target list", async () => {
    const list = await createListWithUser();
    const target = await createListForUser(env.DB, list.userId, "target");
    await createTodo(env.DB, target.id, "target-existing");
    const targetTop = await createTodo(env.DB, target.id, "target-top");
    const todo = await createTodo(env.DB, list.id, "moving");
    const saved = await saveTodoEdit(
      env.DB,
      todo.id,
      list.userId,
      todoEditInput({ title: "moved", targetListId: target.id }),
    );
    expect(saved?.listId).toBe(target.id);
    const savedPosition = saved?.position;
    const targetTopPosition = targetTop.position;
    if (!savedPosition || !targetTopPosition) {
      throw new Error("position is null");
    }
    expect(savedPosition < targetTopPosition).toBe(true);
    expect(
      (await listTodos(env.DB, target.id)).map((item) => item.title),
    ).toEqual(["moved", "target-top", "target-existing"]);
    expect(
      (await listTodos(env.DB, list.id)).map((item) => item.id),
    ).not.toContain(todo.id);
  });

  it("assigns the first position key when moving to an empty list", async () => {
    const list = await createListWithUser();
    const target = await createListForUser(env.DB, list.userId, "empty-target");
    const todo = await createTodo(env.DB, list.id, "moving");
    const saved = await saveTodoEdit(
      env.DB,
      todo.id,
      list.userId,
      todoEditInput({ title: todo.title, targetListId: target.id }),
    );
    expect(saved?.listId).toBe(target.id);
    expect(saved?.position).toBe("a0");
    expect((await listTodos(env.DB, target.id)).map((item) => item.id)).toEqual(
      [todo.id],
    );
  });

  it("returns null when the target list belongs to another user and changes nothing", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "mine");
    const subtask = await createSubtask(env.DB, todo.id, list.userId, "my-sub");
    const result = await saveTodoEdit(
      env.DB,
      todo.id,
      list.userId,
      todoEditInput({
        title: "hijacked",
        targetListId: other.id,
        subtaskUpdates: [
          { id: subtask.id, title: "hijacked", isDone: true, destroy: false },
        ],
        subtaskCreates: [{ title: "hijacked-sub" }],
      }),
    );
    expect(result).toBeNull();
    const fetched = await getTodoForUser(env.DB, todo.id, list.userId);
    expect(fetched?.title).toBe("mine");
    expect(fetched?.listId).toBe(list.id);
    expect(fetched?.position).toBe(todo.position);
    expect(
      (await listSubtasks(env.DB, todo.id, list.userId)).map(
        (item) => item.title,
      ),
    ).toEqual(["my-sub"]);
    expect(await listTodos(env.DB, other.id)).toEqual([]);
  });

  it("returns null when the target list does not exist and changes nothing", async () => {
    const list = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "mine");
    const result = await saveTodoEdit(
      env.DB,
      todo.id,
      list.userId,
      todoEditInput({ title: "hijacked", targetListId: 999999999 }),
    );
    expect(result).toBeNull();
    const fetched = await getTodoForUser(env.DB, todo.id, list.userId);
    expect(fetched?.title).toBe("mine");
    expect(fetched?.listId).toBe(list.id);
    expect(fetched?.position).toBe(todo.position);
  });

  it("keeps the position when the target is the current list", async () => {
    const list = await createListWithUser();
    await createTodo(env.DB, list.id, "older");
    const created = await createTodo(env.DB, list.id, "top");
    const saved = await saveTodoEdit(
      env.DB,
      created.id,
      list.userId,
      todoEditInput({ title: "renamed", targetListId: list.id }),
    );
    expect(saved?.title).toBe("renamed");
    expect(saved?.listId).toBe(list.id);
    expect(saved?.position).toBe(created.position);
  });

  it("throws for a subtask belonging to another todo and saves nothing", async () => {
    const list = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "parent-a");
    const otherTodo = await createTodo(env.DB, list.id, "parent-b");
    const otherSubtask = await createSubtask(
      env.DB,
      otherTodo.id,
      list.userId,
      "other-sub",
    );
    await expect(
      saveTodoEdit(
        env.DB,
        todo.id,
        list.userId,
        todoEditInput({
          title: "should-not-save",
          subtaskUpdates: [
            {
              id: otherSubtask.id,
              title: "hijacked",
              isDone: true,
              destroy: false,
            },
          ],
          subtaskCreates: [{ title: "should-not-create" }],
        }),
      ),
    ).rejects.toThrow("サブタスクが見つかりません");
    await expect(
      saveTodoEdit(
        env.DB,
        todo.id,
        list.userId,
        todoEditInput({
          subtaskUpdates: [
            { id: 999999999, title: "ghost", isDone: false, destroy: false },
          ],
        }),
      ),
    ).rejects.toThrow("サブタスクが見つかりません");
    expect((await getTodoForUser(env.DB, todo.id, list.userId))?.title).toBe(
      "parent-a",
    );
    expect(await listSubtasks(env.DB, todo.id, list.userId)).toEqual([]);
    expect(
      (await listSubtasks(env.DB, otherTodo.id, list.userId)).map(
        (subtask) => subtask.title,
      ),
    ).toEqual(["other-sub"]);
  });

  it("returns null for another users todo and changes nothing", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const created = await createTodo(env.DB, list.id, "mine");
    const subtask = await createSubtask(
      env.DB,
      created.id,
      list.userId,
      "my-sub",
    );
    const result = await saveTodoEdit(
      env.DB,
      created.id,
      other.userId,
      todoEditInput({
        title: "hijacked",
        memo: "hijacked",
        dueDate: "2026-12-10",
        subtaskUpdates: [
          { id: subtask.id, title: "hijacked", isDone: true, destroy: false },
        ],
        subtaskCreates: [{ title: "hijacked-sub" }],
      }),
    );
    expect(result).toBeNull();
    const fetched = await getTodoForUser(env.DB, created.id, list.userId);
    expect(fetched?.title).toBe("mine");
    expect(fetched?.memo).toBeNull();
    expect(fetched?.dueDate).toBeNull();
    expect(
      (await listSubtasks(env.DB, created.id, list.userId)).map(
        (item) => item.title,
      ),
    ).toEqual(["my-sub"]);
  });

  it("returns null for an unknown todo", async () => {
    const list = await createListWithUser();
    expect(
      await saveTodoEdit(env.DB, 999999999, list.userId, todoEditInput()),
    ).toBeNull();
  });
});
