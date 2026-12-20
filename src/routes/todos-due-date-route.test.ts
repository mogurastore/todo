import { describe, expect, it } from "vitest";
import app from "../index";
import { todayDateString } from "../lib/todos";
import { createTodoWithDueDate, formBody } from "../test/request";
import { createUserSession } from "../test/session";

describe("GET /all", () => {
  it("colors past due dates red and today's due date blue, including completed todos", async () => {
    const { cookie } = await createUserSession("Due Date Color All User");
    const today = todayDateString(new Date());
    const overdueTitle = `due overdue ${crypto.randomUUID()}`;
    const doneOverdueTitle = `due done overdue ${crypto.randomUUID()}`;
    const todayTitle = `due today ${crypto.randomUUID()}`;
    const futureTitle = `due future ${crypto.randomUUID()}`;
    await createTodoWithDueDate(cookie, overdueTitle, "2000-01-01");
    const doneId = await createTodoWithDueDate(
      cookie,
      doneOverdueTitle,
      "2000-01-02",
    );
    await createTodoWithDueDate(cookie, todayTitle, today);
    await createTodoWithDueDate(cookie, futureTitle, "2999-01-01");
    const toggled = await app.request(`/todos/${doneId}/toggle`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ returnTo: "/all" }),
    });
    expect(toggled.status).toBe(200);

    const text = await (
      await app.request("/all", { headers: { cookie } })
    ).text();
    expect(text).toContain(
      '<span class="todo-two-line-date todo-due-overdue">2000-01-01</span>',
    );
    expect(text).toContain(
      '<span class="todo-two-line-date todo-due-overdue">2000-01-02</span>',
    );
    expect(text).toContain(
      `<span class="todo-two-line-date todo-due-today">${today}</span>`,
    );
    expect(text).toContain(
      '<span class="todo-two-line-date">2999-01-01</span>',
    );
  });
});

describe("GET /plan", () => {
  it("colors past and today's due dates among candidates", async () => {
    const { cookie } = await createUserSession("Due Date Color Plan User");
    const today = todayDateString(new Date());
    const overdueTitle = `plan due overdue ${crypto.randomUUID()}`;
    const todayTitle = `plan due today ${crypto.randomUUID()}`;
    const futureTitle = `plan due future ${crypto.randomUUID()}`;
    await createTodoWithDueDate(cookie, overdueTitle, "2000-01-03");
    await createTodoWithDueDate(cookie, todayTitle, today);
    await createTodoWithDueDate(cookie, futureTitle, "2999-01-01");

    const text = await (
      await app.request("/plan", { headers: { cookie } })
    ).text();
    expect(text).toContain(
      '<span class="todo-two-line-date todo-due-overdue">2000-01-03</span>',
    );
    expect(text).toContain(
      `<span class="todo-two-line-date todo-due-today">${today}</span>`,
    );
    expect(text).toContain(
      '<span class="todo-two-line-date">2999-01-01</span>',
    );
  });
});
