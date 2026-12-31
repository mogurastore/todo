import { describe, expect, it } from "vitest";

import app from "../index";
import {
  createTodoId,
  createTodoWithDueDate,
  formBody,
  todoIdByTitle,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("GET /plan", () => {
  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/plan");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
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
});

describe("POST /plan/:id", () => {
  it("returns the candidate fragment for another users todo", async () => {
    const alice = await createUserSession("Plan Alice");
    const bob = await createUserSession("Plan Bob");
    const title = `alice plan ${crypto.randomUUID()}`;
    await createTodoId(alice.cookie, title);
    const id = await todoIdByTitle(alice.cookie, title);

    const res = await app.request(`/plan/${id}`, {
      method: "POST",
      headers: { cookie: bob.cookie },
    });
    expect(res.status).toBe(200);
    const fragment = await res.text();
    expect(fragment).toContain('id="plan-candidates"');
    expect(fragment).not.toContain(title);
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
    expect(res.status).toBe(200);

    const page = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(await page.text()).toContain("keep me");
  });

  it("adds the todo to today and returns the candidate fragment without it", async () => {
    const { cookie } = await createUserSession("Plan HTMX Add User");
    const addedTitle = `plan htmx added ${crypto.randomUUID()}`;
    const remainingTitle = `plan htmx remaining ${crypto.randomUUID()}`;
    const addedId = await createTodoId(cookie, addedTitle);
    await createTodoId(cookie, remainingTitle);

    const res = await app.request(`/plan/${addedId}`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const fragment = await res.text();
    expect(fragment).toContain('id="plan-candidates"');
    expect(fragment).not.toContain("<html");
    expect(fragment).not.toContain(addedTitle);
    expect(fragment).toContain(remainingTitle);
  });

  it("promotes the sixth due-date candidate into the fragment", async () => {
    const { cookie } = await createUserSession("Plan HTMX Promote User");
    const titles: string[] = [];
    const ids: number[] = [];
    for (let n = 1; n <= 6; n++) {
      const title = `promote due ${n} ${crypto.randomUUID()}`;
      ids.push(await createTodoWithDueDate(cookie, title, `2030-01-0${n}`));
      titles.push(title);
    }
    const firstId = ids[0];

    const res = await app.request(`/plan/${firstId}`, {
      method: "POST",
      headers: { cookie },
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
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const fragment = await res.text();
    expect(fragment).toContain("候補がありません");
    expect(fragment).not.toContain(title);
  });
});
