import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";
import * as schema from "../../auth-schema";
import { createListWithUser } from "../test/session";
import { archiveListForUser } from "./lists";
import { listPlanCandidates } from "./plan";
import { createTodo, setTodoDone, updateTodo } from "./todos";

describe("listPlanCandidates", () => {
  it("returns only undone todos not scheduled for today", async () => {
    const list = await createListWithUser();
    const today = "2026-12-10";
    const carry = await createTodo(
      env.DB,
      list.id,
      `carry ${crypto.randomUUID()}`,
    );
    await updateTodo(env.DB, carry.id, list.userId, {
      title: carry.title,
      memo: null,
      dueDate: null,
      focusDate: "2026-12-09",
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    });
    const todayTodo = await createTodo(
      env.DB,
      list.id,
      `today ${crypto.randomUUID()}`,
    );
    await updateTodo(env.DB, todayTodo.id, list.userId, {
      title: todayTodo.title,
      memo: null,
      dueDate: null,
      focusDate: today,
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    });
    const done = await createTodo(
      env.DB,
      list.id,
      `done ${crypto.randomUUID()}`,
    );
    await setTodoDone(env.DB, done.id, list.userId, true);
    const plain = await createTodo(
      env.DB,
      list.id,
      `plain ${crypto.randomUUID()}`,
    );

    const candidates = await listPlanCandidates(env.DB, list.userId, today);
    const titles = candidates.map((todo) => todo.title);
    expect(titles).toContain(carry.title);
    expect(titles).toContain(plain.title);
    expect(titles).not.toContain(todayTodo.title);
    expect(titles).not.toContain(done.title);
  });

  it("returns todos from all lists of the user", async () => {
    const list = await createListWithUser();
    const orm = drizzle(env.DB, { schema });
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: list.userId,
        name: `second ${crypto.randomUUID()}`,
        isDefault: false,
        position: "a1",
      })
      .returning();
    const today = "2026-12-10";
    const firstTodo = await createTodo(
      env.DB,
      list.id,
      `first ${crypto.randomUUID()}`,
    );
    const secondTodo = await createTodo(
      env.DB,
      second.id,
      `second ${crypto.randomUUID()}`,
    );

    const candidates = await listPlanCandidates(env.DB, list.userId, today);
    const titles = candidates.map((todo) => todo.title);
    expect(titles).toContain(firstTodo.title);
    expect(titles).toContain(secondTodo.title);
  });

  it("orders by todo position across lists regardless of list position", async () => {
    const list = await createListWithUser();
    const orm = drizzle(env.DB, { schema });
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: list.userId,
        name: `second-order ${crypto.randomUUID()}`,
        isDefault: false,
        position: "a1",
      })
      .returning();
    const [third] = await orm
      .insert(schema.list)
      .values({
        userId: list.userId,
        name: `third-order ${crypto.randomUUID()}`,
        isDefault: false,
        position: "a2",
      })
      .returning();
    const today = "2026-12-10";
    await createTodo(env.DB, list.id, "default-first-created");
    await createTodo(env.DB, list.id, "default-second-created");
    await createTodo(env.DB, second.id, "second-first-created");
    await createTodo(env.DB, second.id, "second-second-created");
    await createTodo(env.DB, third.id, "third-first-created");
    await createTodo(env.DB, third.id, "third-second-created");

    const candidates = await listPlanCandidates(env.DB, list.userId, today);
    expect(candidates.map((todo) => todo.title)).toEqual([
      "third-second-created",
      "third-first-created",
      "second-second-created",
      "second-first-created",
      "default-second-created",
      "default-first-created",
    ]);
  });

  it("excludes todos in archived lists", async () => {
    const list = await createListWithUser();
    const orm = drizzle(env.DB, { schema });
    const [archived] = await orm
      .insert(schema.list)
      .values({
        userId: list.userId,
        name: `archived ${crypto.randomUUID()}`,
        isDefault: false,
        position: "a1",
      })
      .returning();
    const archivedTodo = await createTodo(
      env.DB,
      archived.id,
      `archived ${crypto.randomUUID()}`,
    );
    const plain = await createTodo(
      env.DB,
      list.id,
      `plain ${crypto.randomUUID()}`,
    );
    await archiveListForUser(env.DB, archived.id, list.userId);

    const candidates = await listPlanCandidates(
      env.DB,
      list.userId,
      "2026-12-10",
    );
    const titles = candidates.map((todo) => todo.title);
    expect(titles).toContain(plain.title);
    expect(titles).not.toContain(archivedTodo.title);
  });
});
