import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import * as schema from "../../auth-schema";
import { insertTodos } from "../test/request";
import { createListWithUser } from "../test/session";
import { archiveListForUser, createListForUser } from "./lists";
import { createSubtask, listSubtasks } from "./subtasks";
import {
  createTodo,
  deleteTodo,
  getTodoForUser,
  listTodos,
  listTodosForDisplay,
  listTodosForUser,
  listTodosForUserForDisplay,
  moveTodoToTop,
  saveTodoEdit,
  setTodoDone,
  setTodoFocusDate,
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

  it("assigns a position ahead of all todos of the user across lists", async () => {
    const list = await createListWithUser();
    const second = await createListForUser(env.DB, list.userId, "second");
    const first = await createTodo(env.DB, list.id, "first");
    const otherListFirst = await createTodo(
      env.DB,
      second.id,
      "other-list-first",
    );
    const newest = await createTodo(env.DB, list.id, "newest");
    expect(newest.position < otherListFirst.position).toBe(true);
    expect(otherListFirst.position < first.position).toBe(true);
    const todos = await listTodosForUser(env.DB, list.userId);
    expect(todos.map((todo) => todo.title)).toEqual([
      "newest",
      "other-list-first",
      "first",
    ]);
  });
});
describe("listTodos", () => {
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

  it("filters by focusDate when given", async () => {
    const list = await createListWithUser();
    const today = todayDateString(new Date());
    await createTodo(env.DB, list.id, "focused", today);
    await createTodo(env.DB, list.id, "plain");
    const todos = await listTodos(env.DB, list.id, { focusDate: today });
    expect(todos.map((todo) => todo.title)).toEqual(["focused"]);
  });
});
describe("listTodosForDisplay", () => {
  it("limits completed todos to the 50 most recently updated and keeps active todos in manual order", async () => {
    const list = await createListWithUser();
    const base = new Date("2026-01-01T00:00:00.000Z");
    await insertTodos(list.id, [
      {
        title: "active-0",
        position: "a0000",
        isDone: false,
        updatedAt: base,
      },
      {
        title: "active-1",
        position: "a0001",
        isDone: false,
        updatedAt: base,
      },
      {
        title: "active-2",
        position: "a0002",
        isDone: false,
        updatedAt: base,
      },
      ...Array.from({ length: 55 }, (_, i) => ({
        title: `done-${String(i).padStart(3, "0")}`,
        position: `b${String(i).padStart(4, "0")}`,
        isDone: true,
        updatedAt: new Date(base.getTime() + i * 60_000),
      })),
    ]);

    const { todos, completedTotal } = await listTodosForDisplay(
      env.DB,
      list.id,
    );
    expect(completedTotal).toBe(55);
    expect(
      todos.filter((todo) => !todo.isDone).map((todo) => todo.title),
    ).toEqual(["active-0", "active-1", "active-2"]);
    const completedTitles = todos
      .filter((todo) => todo.isDone)
      .map((todo) => todo.title);
    expect(completedTitles).toHaveLength(50);
    expect(completedTitles[0]).toBe("done-054");
    expect(completedTitles[49]).toBe("done-005");
    expect(completedTitles).not.toContain("done-004");

    const all = await listTodos(env.DB, list.id);
    expect(all.filter((todo) => todo.isDone)).toHaveLength(55);
  });

  it("orders completed todos with equal updatedAt by id descending", async () => {
    const list = await createListWithUser();
    const stamp = new Date("2026-02-01T00:00:00.000Z");
    await insertTodos(list.id, [
      { title: "tie-a", position: "a0000", isDone: true, updatedAt: stamp },
      { title: "tie-b", position: "a0001", isDone: true, updatedAt: stamp },
      { title: "tie-c", position: "a0002", isDone: true, updatedAt: stamp },
    ]);

    const { todos, completedTotal } = await listTodosForDisplay(
      env.DB,
      list.id,
    );
    expect(completedTotal).toBe(3);
    expect(todos.map((todo) => todo.title)).toEqual([
      "tie-c",
      "tie-b",
      "tie-a",
    ]);
  });

  it("filters by focusDate and counts only matching completed todos", async () => {
    const list = await createListWithUser();
    const today = todayDateString(new Date());
    const stamp = new Date("2026-03-01T00:00:00.000Z");
    await insertTodos(list.id, [
      {
        title: "focused-done",
        position: "a0000",
        isDone: true,
        updatedAt: stamp,
        focusDate: today,
      },
      {
        title: "plain-done",
        position: "a0001",
        isDone: true,
        updatedAt: new Date(stamp.getTime() + 60_000),
      },
      {
        title: "focused-active",
        position: "a0002",
        isDone: false,
        updatedAt: stamp,
        focusDate: today,
      },
    ]);

    const { todos, completedTotal } = await listTodosForDisplay(
      env.DB,
      list.id,
      {
        focusDate: today,
      },
    );
    expect(completedTotal).toBe(1);
    expect(
      todos.filter((todo) => todo.isDone).map((todo) => todo.title),
    ).toEqual(["focused-done"]);
    expect(
      todos.filter((todo) => !todo.isDone).map((todo) => todo.title),
    ).toEqual(["focused-active"]);
  });
});

describe("listTodosForUserForDisplay", () => {
  it("limits completed todos across lists and excludes archived lists", async () => {
    const list = await createListWithUser();
    const second = await createListForUser(
      env.DB,
      list.userId,
      "second-display",
    );
    const archived = await createListForUser(
      env.DB,
      list.userId,
      "archived-display",
    );
    const base = new Date("2026-01-01T00:00:00.000Z");
    await insertTodos(
      list.id,
      Array.from({ length: 30 }, (_, i) => ({
        title: `a-done-${String(i).padStart(2, "0")}`,
        position: `a${String(i).padStart(4, "0")}`,
        isDone: true,
        updatedAt: new Date(base.getTime() + i * 60_000),
      })),
    );
    await insertTodos(
      second.id,
      Array.from({ length: 30 }, (_, i) => ({
        title: `b-done-${String(i).padStart(2, "0")}`,
        position: `a${String(i).padStart(4, "0")}`,
        isDone: true,
        updatedAt: new Date(base.getTime() + (100 + i) * 60_000),
      })),
    );
    await insertTodos(archived.id, [
      {
        title: "archived-done",
        position: "a0000",
        isDone: true,
        updatedAt: new Date(base.getTime() + 999 * 60_000),
      },
    ]);
    await archiveListForUser(env.DB, archived.id, list.userId);

    const { todos, completedTotal } = await listTodosForUserForDisplay(
      env.DB,
      list.userId,
    );
    expect(completedTotal).toBe(60);
    const completedTitles = todos
      .filter((todo) => todo.isDone)
      .map((todo) => todo.title);
    expect(completedTitles).toHaveLength(50);
    expect(completedTitles[0]).toBe("b-done-29");
    expect(completedTitles).toContain("a-done-10");
    expect(completedTitles).not.toContain("a-done-09");
    expect(completedTitles).not.toContain("archived-done");
  });

  it("orders completed todos with equal updatedAt by id descending", async () => {
    const list = await createListWithUser();
    const second = await createListForUser(
      env.DB,
      list.userId,
      "second-display-tie",
    );
    const stamp = new Date("2026-02-01T00:00:00.000Z");
    await insertTodos(list.id, [
      { title: "tie-a", position: "a0000", isDone: true, updatedAt: stamp },
    ]);
    await insertTodos(second.id, [
      { title: "tie-b", position: "a0000", isDone: true, updatedAt: stamp },
    ]);
    await insertTodos(list.id, [
      { title: "tie-c", position: "a0001", isDone: true, updatedAt: stamp },
    ]);

    const { todos, completedTotal } = await listTodosForUserForDisplay(
      env.DB,
      list.userId,
    );
    expect(completedTotal).toBe(3);
    expect(todos.map((todo) => todo.title)).toEqual([
      "tie-c",
      "tie-b",
      "tie-a",
    ]);
  });

  it("keeps active todos in manual order across lists without a limit", async () => {
    const list = await createListWithUser();
    const second = await createListForUser(
      env.DB,
      list.userId,
      "second-display-active",
    );
    const stamp = new Date("2026-03-01T00:00:00.000Z");
    const all = Array.from({ length: 55 }, (_, i) => ({
      title: `act-${String(i).padStart(2, "0")}`,
      position: `a${String(i).padStart(4, "0")}`,
      isDone: false,
      updatedAt: stamp,
    }));
    await insertTodos(
      list.id,
      all.filter((_, i) => i % 2 === 0),
    );
    await insertTodos(
      second.id,
      all.filter((_, i) => i % 2 === 1),
    );

    const { todos, completedTotal } = await listTodosForUserForDisplay(
      env.DB,
      list.userId,
    );
    expect(completedTotal).toBe(0);
    expect(todos.map((todo) => todo.title)).toEqual(
      all.map((row) => row.title),
    );
  });

  it("filters by focusDate and counts only matching completed todos", async () => {
    const list = await createListWithUser();
    const second = await createListForUser(
      env.DB,
      list.userId,
      "second-display-focus",
    );
    const today = todayDateString(new Date());
    const stamp = new Date("2026-04-01T00:00:00.000Z");
    await insertTodos(list.id, [
      {
        title: "focused-done",
        position: "a0000",
        isDone: true,
        updatedAt: new Date(stamp.getTime() + 60_000),
        focusDate: today,
      },
      {
        title: "plain-done",
        position: "a0001",
        isDone: true,
        updatedAt: new Date(stamp.getTime() + 120_000),
      },
      {
        title: "focused-active",
        position: "a0002",
        isDone: false,
        updatedAt: stamp,
        focusDate: today,
      },
    ]);
    await insertTodos(second.id, [
      {
        title: "focused-done-older",
        position: "a0000",
        isDone: true,
        updatedAt: stamp,
        focusDate: today,
      },
    ]);

    const { todos, completedTotal } = await listTodosForUserForDisplay(
      env.DB,
      list.userId,
      { focusDate: today },
    );
    expect(completedTotal).toBe(2);
    expect(
      todos.filter((todo) => todo.isDone).map((todo) => todo.title),
    ).toEqual(["focused-done", "focused-done-older"]);
    expect(
      todos.filter((todo) => !todo.isDone).map((todo) => todo.title),
    ).toEqual(["focused-active"]);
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
describe("updateTodo", () => {
  it("returns null for another users and unknown todo", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const created = await createTodo(env.DB, list.id, "mine update");
    const input = {
      title: "changed",
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    } as const;
    expect(
      await updateTodo(env.DB, created.id, other.userId, input),
    ).toBeNull();
    expect(await updateTodo(env.DB, 999999999, list.userId, input)).toBeNull();
    const fetched = await getTodoForUser(env.DB, created.id, list.userId);
    expect(fetched?.title).toBe("mine update");
  });
});
describe("deleteTodo", () => {
  it("returns false for another users and unknown todo", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const created = await createTodo(env.DB, list.id, "mine delete");
    expect(await deleteTodo(env.DB, created.id, other.userId)).toBe(false);
    expect(await deleteTodo(env.DB, 999999999, list.userId)).toBe(false);
    expect(
      await getTodoForUser(env.DB, created.id, list.userId),
    ).not.toBeNull();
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
      "third-second-created",
      "third-first-created",
      "second-second-created",
      "second-first-created",
      "default-second-created",
      "default-first-created",
    ]);
  });

  it("excludes todos in archived lists with and without focusDate", async () => {
    const list = await createListWithUser();
    const archived = await createListForUser(
      env.DB,
      list.userId,
      "archived-list",
    );
    const today = todayDateString(new Date());
    await createTodo(env.DB, archived.id, "archived-focus", today);
    await createTodo(env.DB, list.id, "plain-focus", today);
    await archiveListForUser(env.DB, archived.id, list.userId);

    const all = await listTodosForUser(env.DB, list.userId);
    expect(all.map((todo) => todo.title)).toEqual(["plain-focus"]);
    const focused = await listTodosForUser(env.DB, list.userId, {
      focusDate: today,
    });
    expect(focused.map((todo) => todo.title)).toEqual(["plain-focus"]);
  });
});
describe("moveTodoToTop", () => {
  it("moves a todo to the top of its list", async () => {
    const list = await createListWithUser();
    const first = await createTodo(env.DB, list.id, "first");
    await createTodo(env.DB, list.id, "second");
    const third = await createTodo(env.DB, list.id, "third");
    const moved = await moveTodoToTop(env.DB, first.id, list.userId);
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

  it("moves a todo ahead of todos in an archived list", async () => {
    const list = await createListWithUser();
    const archived = await createListForUser(env.DB, list.userId, "archived");
    await createTodo(env.DB, archived.id, "archived older");
    const archivedTop = await createTodo(env.DB, archived.id, "archived top");
    await archiveListForUser(env.DB, archived.id, list.userId);
    const older = await createTodo(env.DB, list.id, "older");
    const top = await createTodo(env.DB, list.id, "top");
    const moved = await moveTodoToTop(env.DB, older.id, list.userId);
    const movedPosition = moved?.position;
    const archivedTopPosition = archivedTop.position;
    if (!movedPosition || !archivedTopPosition) {
      throw new Error("position is null");
    }
    expect(movedPosition < archivedTopPosition).toBe(true);
    const todos = await listTodosForUser(env.DB, list.userId);
    expect(todos.map((todo) => todo.id)).toEqual([older.id, top.id]);
  });

  it("moves a completed todo ahead of active todos", async () => {
    const list = await createListWithUser();
    const done = await createTodo(env.DB, list.id, "done older");
    const doneFirst = await createTodo(env.DB, list.id, "done first");
    const activeTop = await createTodo(env.DB, list.id, "active top");
    await setTodoDone(env.DB, done.id, list.userId, true);
    await setTodoDone(env.DB, doneFirst.id, list.userId, true);
    const moved = await moveTodoToTop(env.DB, done.id, list.userId);
    const movedPosition = moved?.position;
    const activeTopPosition = activeTop.position;
    if (!movedPosition || !activeTopPosition) {
      throw new Error("position is null");
    }
    expect(movedPosition < activeTopPosition).toBe(true);
  });

  it("moves a todo in an archived list ahead of every todo of the user", async () => {
    const list = await createListWithUser();
    const archived = await createListForUser(
      env.DB,
      list.userId,
      "archived target",
    );
    const older = await createTodo(env.DB, archived.id, "archived older");
    const archivedTop = await createTodo(env.DB, archived.id, "archived top");
    await archiveListForUser(env.DB, archived.id, list.userId);
    const activeTop = await createTodo(env.DB, list.id, "active top");
    const moved = await moveTodoToTop(env.DB, older.id, list.userId);
    const movedPosition = moved?.position;
    const activeTopPosition = activeTop.position;
    if (!movedPosition || !activeTopPosition) {
      throw new Error("position is null");
    }
    expect(movedPosition < activeTopPosition).toBe(true);
    const todos = await listTodos(env.DB, archived.id);
    expect(todos.map((todo) => todo.id)).toEqual([older.id, archivedTop.id]);
  });

  it("keeps the position of a todo already at the top", async () => {
    const list = await createListWithUser();
    await createTodo(env.DB, list.id, "older");
    const top = await createTodo(env.DB, list.id, "top");
    const moved = await moveTodoToTop(env.DB, top.id, list.userId);
    expect(moved?.position).toBe(top.position);
    const todos = await listTodos(env.DB, list.id);
    expect(todos.map((todo) => todo.title)).toEqual(["top", "older"]);
    expect(todos[0].position).toBe(top.position);
  });

  it("keeps the position of the only todo in a list", async () => {
    const list = await createListWithUser();
    const only = await createTodo(env.DB, list.id, "only");
    const moved = await moveTodoToTop(env.DB, only.id, list.userId);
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
    expect(await moveTodoToTop(env.DB, older.id, other.userId)).toBeNull();
    const todos = await listTodos(env.DB, list.id);
    expect(todos.map((todo) => todo.title)).toEqual(["top", "older"]);
    expect(todos[0].position).toBe(top.position);
    expect(todos[1].position).toBe(older.position);
  });

  it("returns null for an unknown todo", async () => {
    const list = await createListWithUser();
    expect(await moveTodoToTop(env.DB, 999999999, list.userId)).toBeNull();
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
    await createSubtask(env.DB, todo.id, list.userId, "my-sub");
    const result = await saveTodoEdit(
      env.DB,
      todo.id,
      list.userId,
      todoEditInput({
        title: "hijacked",
        targetListId: other.id,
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

  it("returns null for another users todo and changes nothing", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const created = await createTodo(env.DB, list.id, "mine");
    await createSubtask(env.DB, created.id, list.userId, "my-sub");
    const result = await saveTodoEdit(
      env.DB,
      created.id,
      other.userId,
      todoEditInput({
        title: "hijacked",
        memo: "hijacked",
        dueDate: "2026-12-10",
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
