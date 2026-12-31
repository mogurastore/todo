import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it } from "vitest";

import * as schema from "../../auth-schema";
import app from "../index";
import { ensureDefaultList } from "../lib/lists";
import { createTodo, todayDateString, yesterdayDateString } from "../lib/todos";
import {
  createTodoId,
  expectClientScriptOnce,
  formBody,
  setFocusDate,
  todoIdByTitle,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("GET /plan (MPA)", () => {
  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/plan");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("shows candidates grouped without completed and today todos", async () => {
    const { cookie, userId } = await createUserSession("Plan Page User");
    const carryTitle = `carry ${crypto.randomUUID()}`;
    const dueTitle = `due ${crypto.randomUUID()}`;
    const recentTitle = `recent ${crypto.randomUUID()}`;
    const todayTitle = `today ${crypto.randomUUID()}`;
    const doneTitle = `done ${crypto.randomUUID()}`;
    await createTodoId(cookie, carryTitle);
    await createTodoId(cookie, dueTitle);
    await createTodoId(cookie, recentTitle);
    await createTodoId(cookie, todayTitle);
    await createTodoId(cookie, doneTitle);

    await setFocusDate(
      userId,
      await todoIdByTitle(cookie, carryTitle),
      yesterdayDateString(todayDateString(new Date())),
    );
    const dueId = await todoIdByTitle(cookie, dueTitle);
    const markedDue = await app.request(`/todos/${dueId}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: dueTitle, dueDate: "2030-01-01" }),
    });
    expect(markedDue.status).toBe(302);
    const todayId = await todoIdByTitle(cookie, todayTitle);
    const markedToday = await app.request(`/todos/${todayId}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: todayTitle, isToday: "on" }),
    });
    expect(markedToday.status).toBe(302);
    const doneId = await todoIdByTitle(cookie, doneTitle);
    const markedDone = await app.request(`/todos/${doneId}/toggle`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ returnTo: "/all" }),
    });
    expect(markedDone.status).toBe(200);

    const res = await app.request("/plan", { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();
    expectClientScriptOnce(text);
    expect(text).toContain(carryTitle);
    expect(text).toContain(dueTitle);
    expect(text).toContain(recentTitle);
    expect(text).not.toContain(todayTitle);
    expect(text).not.toContain(doneTitle);
  });

  it("matches the todo list markup", async () => {
    const { cookie } = await createUserSession("Plan Markup User");
    const title = `markup ${crypto.randomUUID()}`;
    await createTodoId(cookie, title);

    const text = await (
      await app.request("/plan", { headers: { cookie } })
    ).text();
    expect(text).toContain("<h4>昨日のフォーカス</h4>");
    expect(text).toContain("todo-item todo-two-line todo-plan");
    expect(text).toContain("todo-plan-add");
  });

  it("shows plan link in header, not in menu", async () => {
    const { cookie } = await createUserSession("Plan Header User");
    const text = await (
      await app.request("/plan", { headers: { cookie } })
    ).text();
    const headerStart = text.indexOf("<header");
    const headerEnd = text.indexOf("</header>");
    const detailsStart = text.indexOf("<details");
    const detailsEnd = text.indexOf("</details>");
    const planIndex = text.indexOf('href="/plan"');
    expect(planIndex).toBeGreaterThanOrEqual(headerStart);
    expect(planIndex).toBeLessThan(headerEnd);
    expect(text.slice(detailsStart, detailsEnd)).not.toContain('href="/plan"');
  });

  it("limits due-date candidates to five nearest", async () => {
    const { cookie } = await createUserSession("Plan Limit User");
    const titles = await Promise.all(
      [1, 2, 3, 4, 5, 6].map(async (n) => {
        const title = `limit due ${n} ${crypto.randomUUID()}`;
        await createTodoId(cookie, title);
        const id = await todoIdByTitle(cookie, title);
        const marked = await app.request(`/todos/${id}/full-edit`, {
          method: "POST",
          headers: {
            cookie,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: formBody({ title, dueDate: `2030-01-0${n}` }),
        });
        expect(marked.status).toBe(302);
        return title;
      }),
    );

    const text = await (
      await app.request("/plan", { headers: { cookie } })
    ).text();
    for (const title of titles.slice(0, 5)) {
      expect(text).toContain(title);
    }
    expect(text).not.toContain(titles[5]);
  });

  it("shows todos from non-default lists", async () => {
    const { cookie, userId } = await createUserSession("Plan Cross List User");
    const orm = drizzle(env.DB, { schema });
    const user = { id: userId };
    const def = await ensureDefaultList(env.DB, user.id);
    const [second] = await orm
      .insert(schema.list)
      .values({
        userId: user.id,
        name: "second",
        isDefault: false,
        position: "a1",
      })
      .returning();
    const defTitle = `def plan ${crypto.randomUUID()}`;
    const secondTitle = `second plan ${crypto.randomUUID()}`;
    await createTodo(env.DB, def.id, defTitle);
    await createTodo(env.DB, second.id, secondTitle);

    const text = await (
      await app.request("/plan", { headers: { cookie } })
    ).text();
    expect(text).toContain(defTitle);
    expect(text).toContain(secondTitle);
  });
});

describe("POST /plan/:id (MPA)", () => {
  it("adds the todo to today and stays on plan", async () => {
    const { cookie } = await createUserSession("Plan Add User");
    const title = `plan target ${crypto.randomUUID()}`;
    await createTodoId(cookie, title);
    const id = await todoIdByTitle(cookie, title);

    const res = await app.request(`/plan/${id}`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/plan");

    const focus = await app.request("/", { headers: { cookie } });
    expect(await focus.text()).toContain(title);

    const plan = await app.request("/plan", { headers: { cookie } });
    expect(await plan.text()).not.toContain(title);
  });

  it("returns 404 for a completed todo", async () => {
    const { cookie } = await createUserSession("Plan Done User");
    const title = `plan done ${crypto.randomUUID()}`;
    await createTodoId(cookie, title);
    const id = await todoIdByTitle(cookie, title);
    const toggled = await app.request(`/todos/${id}/toggle`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ returnTo: "/all" }),
    });
    expect(toggled.status).toBe(200);

    const res = await app.request(`/plan/${id}`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(404);
  });

  it("returns 404 for another users todo", async () => {
    const alice = await createUserSession("Plan Alice");
    const bob = await createUserSession("Plan Bob");
    const title = `alice plan ${crypto.randomUUID()}`;
    await createTodoId(alice.cookie, title);
    const id = await todoIdByTitle(alice.cookie, title);

    const res = await app.request(`/plan/${id}`, {
      method: "POST",
      headers: { cookie: bob.cookie },
    });
    expect(res.status).toBe(404);
  });

  it("preserves the memo when adding to today", async () => {
    const { cookie } = await createUserSession("Plan Memo User");
    const title = `plan memo ${crypto.randomUUID()}`;
    await createTodoId(cookie, title);
    const id = await todoIdByTitle(cookie, title);
    const saved = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, memo: "keep me" }),
    });
    expect(saved.status).toBe(302);

    const res = await app.request(`/plan/${id}`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(302);

    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(await page.text()).toContain("keep me");
  });
});

describe("POST /plan/:id (htmx)", () => {
  it("adds the todo to today and returns the candidate fragment without it", async () => {
    const { cookie } = await createUserSession("Plan HTMX Add User");
    const addedTitle = `plan htmx added ${crypto.randomUUID()}`;
    const remainingTitle = `plan htmx remaining ${crypto.randomUUID()}`;
    const addedId = await createTodoId(cookie, addedTitle);
    await createTodoId(cookie, remainingTitle);

    const res = await app.request(`/plan/${addedId}`, {
      method: "POST",
      headers: { cookie, "HX-Request": "true" },
    });
    expect(res.status).toBe(200);
    const fragment = await res.text();
    expect(fragment).toContain('id="plan-candidates"');
    expect(fragment).not.toContain("<html");
    expect(fragment).not.toContain(addedTitle);
    expect(fragment).toContain(remainingTitle);

    const focus = await app.request("/", { headers: { cookie } });
    expect(await focus.text()).toContain(addedTitle);
  });

  it("posts the add form to the candidate fragment target", async () => {
    const { cookie } = await createUserSession("Plan HTMX Form User");
    const title = `plan htmx form ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);

    const res = await app.request("/plan", { headers: { cookie } });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('id="plan-candidates"');
    expect(text).toContain(`hx-post="/plan/${id}"`);
    expect(text).toContain('hx-target="#plan-candidates"');
    expect(text).toContain('hx-swap="outerHTML"');
    expect(text).toContain(`action="/plan/${id}"`);
  });

  it("promotes the sixth due-date candidate into the fragment", async () => {
    const { cookie } = await createUserSession("Plan HTMX Promote User");
    const titles: string[] = [];
    let firstId = 0;
    for (let n = 1; n <= 6; n++) {
      const title = `promote due ${n} ${crypto.randomUUID()}`;
      const id = await createTodoId(cookie, title);
      if (n === 1) {
        firstId = id;
      }
      const marked = await app.request(`/todos/${id}/full-edit`, {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({ title, dueDate: `2030-01-0${n}` }),
      });
      expect(marked.status).toBe(302);
      titles.push(title);
    }

    const before = await (
      await app.request("/plan", { headers: { cookie } })
    ).text();
    expect(before).toContain(titles[0]);
    expect(before).not.toContain(titles[5]);

    const res = await app.request(`/plan/${firstId}`, {
      method: "POST",
      headers: { cookie, "HX-Request": "true" },
    });
    expect(res.status).toBe(200);
    const fragment = await res.text();
    expect(fragment).not.toContain(titles[0]);
    expect(fragment).toContain(titles[5]);
  });

  it("shows the empty message when the last candidate is added", async () => {
    const { cookie } = await createUserSession("Plan HTMX Empty User");
    const title = `plan htmx last ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);

    const res = await app.request(`/plan/${id}`, {
      method: "POST",
      headers: { cookie, "HX-Request": "true" },
    });
    expect(res.status).toBe(200);
    const fragment = await res.text();
    expect(fragment).toContain("候補がありません");
    expect(fragment).not.toContain(title);
  });

  it("returns the current candidate fragment for a completed todo", async () => {
    const { cookie } = await createUserSession("Plan HTMX Done User");
    const title = `plan htmx done ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const toggled = await app.request(`/todos/${id}/toggle`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ returnTo: "/all" }),
    });
    expect(toggled.status).toBe(200);

    const res = await app.request(`/plan/${id}`, {
      method: "POST",
      headers: { cookie, "HX-Request": "true" },
    });
    expect(res.status).toBe(200);
    const fragment = await res.text();
    expect(fragment).toContain('id="plan-candidates"');
    expect(fragment).not.toContain("<html");
    expect(fragment).not.toContain(title);
  });
});
