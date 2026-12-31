import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import * as schema from "../../auth-schema";
import { createListWithUser } from "../test/session";
import {
  copySubtasksToTodo,
  countSubtasksByTodoIds,
  createSubtask,
  deleteSubtask,
  getSubtaskForUser,
  listSubtasks,
  setSubtaskDone,
  updateSubtaskTitle,
} from "./subtasks";
import { createTodo, setTodoDone } from "./todos";

describe("deleteTodo cascade", () => {
  it("removes subtasks with the parent", async () => {
    const list = await createListWithUser();
    const { createTodo, deleteTodo } = await import("./todos");
    const todo = await createTodo(env.DB, list.id, "parent");
    await createSubtask(env.DB, todo.id, list.userId, "child");
    expect(await deleteTodo(env.DB, todo.id, list.userId)).toBe(true);
    const orm = drizzle(env.DB, { schema });
    const rows = await orm
      .select()
      .from(schema.subtask)
      .where(eq(schema.subtask.todoId, todo.id));
    expect(rows).toEqual([]);
  });
});
describe("createSubtask and listSubtasks", () => {
  it("creates subtasks and lists them newest first", async () => {
    const list = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "parent");
    const first = await createSubtask(env.DB, todo.id, list.userId, "first");
    const second = await createSubtask(env.DB, todo.id, list.userId, "second");
    expect(first.position).toBe("a0");
    expect(second.position < first.position).toBe(true);
    const subtasks = await listSubtasks(env.DB, todo.id, list.userId);
    expect(subtasks.map((s) => s.title)).toEqual(["second", "first"]);
  });

  it("returns empty for another users todo", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "mine");
    await createSubtask(env.DB, todo.id, list.userId, "secret");
    expect(await listSubtasks(env.DB, todo.id, other.userId)).toEqual([]);
  });

  it("throws when the parent todo is another users or unknown", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "mine");
    await expect(
      createSubtask(env.DB, todo.id, other.userId, "child"),
    ).rejects.toThrow("Todoが見つかりません");
    await expect(
      createSubtask(env.DB, 999999999, list.userId, "child"),
    ).rejects.toThrow("Todoが見つかりません");
  });
});
describe("setSubtaskDone", () => {
  it("toggles done independently from parent", async () => {
    const list = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "parent");
    const sub = await createSubtask(env.DB, todo.id, list.userId, "child");
    expect(sub.isDone).toBe(false);
    const done = await setSubtaskDone(env.DB, sub.id, list.userId, true);
    expect(done?.isDone).toBe(true);
    const parent = await createTodo(env.DB, list.id, "check parent");
    expect(parent.isDone).toBe(false);
  });

  it("returns null for another users and unknown subtask", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "parent");
    const sub = await createSubtask(env.DB, todo.id, list.userId, "child");
    expect(await setSubtaskDone(env.DB, sub.id, other.userId, true)).toBeNull();
    expect(
      await setSubtaskDone(env.DB, 999999999, list.userId, true),
    ).toBeNull();
    expect((await getSubtaskForUser(env.DB, sub.id, list.userId))?.isDone).toBe(
      false,
    );
  });
});
describe("updateSubtaskTitle and deleteSubtask", () => {
  it("renames and deletes", async () => {
    const list = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "parent");
    const sub = await createSubtask(env.DB, todo.id, list.userId, "old");
    const renamed = await updateSubtaskTitle(
      env.DB,
      sub.id,
      list.userId,
      "new",
    );
    expect(renamed?.title).toBe("new");
    expect(await getSubtaskForUser(env.DB, sub.id, list.userId)).not.toBeNull();
    expect(await deleteSubtask(env.DB, sub.id, list.userId)).toBe(true);
    expect(await getSubtaskForUser(env.DB, sub.id, list.userId)).toBeNull();
  });

  it("returns null or false for another users and unknown subtask", async () => {
    const list = await createListWithUser();
    const other = await createListWithUser();
    const todo = await createTodo(env.DB, list.id, "parent");
    const sub = await createSubtask(env.DB, todo.id, list.userId, "child");
    expect(await getSubtaskForUser(env.DB, sub.id, other.userId)).toBeNull();
    expect(await getSubtaskForUser(env.DB, 999999999, list.userId)).toBeNull();
    expect(
      await updateSubtaskTitle(env.DB, sub.id, other.userId, "new"),
    ).toBeNull();
    expect(
      await updateSubtaskTitle(env.DB, 999999999, list.userId, "new"),
    ).toBeNull();
    expect(await deleteSubtask(env.DB, sub.id, other.userId)).toBe(false);
    expect(await deleteSubtask(env.DB, 999999999, list.userId)).toBe(false);
    expect((await getSubtaskForUser(env.DB, sub.id, list.userId))?.title).toBe(
      "child",
    );
  });
});
describe("setTodoDone recurrence copies subtasks unchecked", () => {
  it("spawns subtasks as not done", async () => {
    const list = await createListWithUser();
    const todo = await createTodo(
      env.DB,
      list.id,
      `repeat ${crypto.randomUUID()}`,
    );
    const { updateTodo } = await import("./todos");
    await updateTodo(env.DB, todo.id, list.userId, {
      title: todo.title,
      memo: null,
      dueDate: "2026-12-10",
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: "day",
      recurrenceWeekdays: null,
    });
    await createSubtask(env.DB, todo.id, list.userId, "child1");
    const doneChild = await createSubtask(
      env.DB,
      todo.id,
      list.userId,
      "child2",
    );
    await setSubtaskDone(env.DB, doneChild.id, list.userId, true);
    await setTodoDone(env.DB, todo.id, list.userId, true);

    const orm = drizzle(env.DB, { schema });
    const { eq } = await import("drizzle-orm");
    const children = await orm
      .select()
      .from(schema.todo)
      .where(eq(schema.todo.spawnedFromId, todo.id));
    expect(children).toHaveLength(1);
    const spawnedSubs = await listSubtasks(env.DB, children[0].id, list.userId);
    expect(spawnedSubs.map((s) => s.title).sort()).toEqual([
      "child1",
      "child2",
    ]);
    expect(spawnedSubs.every((s) => s.isDone === false)).toBe(true);
  });
});
describe("countSubtasksByTodoIds", () => {
  it("returns total and done per todo in one call", async () => {
    const list = await createListWithUser();
    const todoA = await createTodo(
      env.DB,
      list.id,
      `parent-a ${crypto.randomUUID()}`,
    );
    const todoB = await createTodo(
      env.DB,
      list.id,
      `parent-b ${crypto.randomUUID()}`,
    );
    await createSubtask(env.DB, todoA.id, list.userId, "a1");
    const a2 = await createSubtask(env.DB, todoA.id, list.userId, "a2");
    await setSubtaskDone(env.DB, a2.id, list.userId, true);
    await createSubtask(env.DB, todoB.id, list.userId, "b1");

    const counts = await countSubtasksByTodoIds(env.DB, [todoA.id, todoB.id]);
    expect(counts.get(todoA.id)).toEqual({ total: 2, done: 1 });
    expect(counts.get(todoB.id)).toEqual({ total: 1, done: 0 });
  });

  it("handles more than 100 todo ids", async () => {
    const list = await createListWithUser();
    const orm = drizzle(env.DB, { schema });
    const subtaskDonePatterns = [[], [false, true], [true, true, false]];
    const todoIds: number[] = [];
    const expected = new Map<number, { total: number; done: number }>();
    for (let i = 0; i < 150; i++) {
      const [todo] = await orm
        .insert(schema.todo)
        .values({ listId: list.id, title: `bulk-${i}`, position: "a0" })
        .returning({ id: schema.todo.id });
      todoIds.push(todo.id);
      const doneFlags = subtaskDonePatterns[i % subtaskDonePatterns.length];
      for (let j = 0; j < doneFlags.length; j++) {
        await orm.insert(schema.subtask).values({
          todoId: todo.id,
          title: `sub-${i}-${j}`,
          position: `a${j}`,
          isDone: doneFlags[j],
        });
      }
      if (doneFlags.length > 0) {
        expected.set(todo.id, {
          total: doneFlags.length,
          done: doneFlags.filter(Boolean).length,
        });
      }
    }

    expect(await countSubtasksByTodoIds(env.DB, todoIds)).toEqual(expected);
  });

  it("returns empty for empty ids and omits todos without subtasks", async () => {
    const list = await createListWithUser();
    const todo = await createTodo(
      env.DB,
      list.id,
      `parent-empty ${crypto.randomUUID()}`,
    );
    expect(await countSubtasksByTodoIds(env.DB, [])).toEqual(new Map());
    expect(await countSubtasksByTodoIds(env.DB, [todo.id])).toEqual(new Map());
  });
});
describe("copySubtasksToTodo", () => {
  it("copies subtasks as not done", async () => {
    const list = await createListWithUser();
    const from = await createTodo(env.DB, list.id, "from");
    const to = await createTodo(env.DB, list.id, "to");
    await createSubtask(env.DB, from.id, list.userId, "copied-1");
    const done = await createSubtask(env.DB, from.id, list.userId, "copied-2");
    await setSubtaskDone(env.DB, done.id, list.userId, true);

    await copySubtasksToTodo(env.DB, from.id, to.id);

    const copied = await listSubtasks(env.DB, to.id, list.userId);
    expect(copied.map((s) => s.title).sort()).toEqual(["copied-1", "copied-2"]);
    expect(copied.every((s) => s.isDone === false)).toBe(true);
  });

  it("creates nothing when the source has no subtasks", async () => {
    const list = await createListWithUser();
    const from = await createTodo(env.DB, list.id, "from-empty");
    const to = await createTodo(env.DB, list.id, "to-empty");
    await copySubtasksToTodo(env.DB, from.id, to.id);
    expect(await listSubtasks(env.DB, to.id, list.userId)).toEqual([]);
  });
});
