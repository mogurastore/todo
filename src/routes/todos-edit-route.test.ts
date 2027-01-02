import { beforeAll, describe, expect, it } from "vitest";
import app from "../index";
import {
  createListId,
  createTodoId,
  createTodoWithDueDate,
  createTodoWithSubtasks,
  createTodoWithWeeklyRecurrence,
  editPageText,
  formBody,
  isTodayInputs,
} from "../test/request";
import { createUserSession } from "../test/session";

describe("GET /todos/:id/edit", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Simple Edit User")).cookie;
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/edit");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("shows title, list, today plan and memo fields that autosave on blur or change", async () => {
    const title = `simple edit ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const listId = await createListId(cookie, `list ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/edit?returnTo=%2Fall`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("<h3>編集</h3>");
    expect(text).not.toContain(`action="/todos/${id}/edit"`);
    expect(text).toContain('name="title"');
    expect(text).toContain(title);
    expect(text).toContain('name="listId"');
    expect(text).toContain("所属リスト");
    expect(text).toContain(`value="${listId}"`);
    expect(text).toContain('name="isToday"');
    expect(text).toContain('aria-label="今日の予定"');
    expect(text).toContain("今日の予定");
    expect(text).toContain('hx-include="#is-today-hidden"');
    const todayInputs = isTodayInputs(text);
    expect(todayInputs).toHaveLength(2);
    expect(todayInputs[0]).toContain('value="false"');
    expect(todayInputs[1]).toContain('type="checkbox"');
    expect(todayInputs[1]).not.toContain("checked");
    expect(text).toContain('name="memo"');
    expect(text).toContain('aria-label="メモ"');
    expect(
      text.match(new RegExp(`hx-post="/todos/${id}/edit"`, "g")),
    ).toHaveLength(4);
    expect(text.match(/hx-trigger="blur changed"/g)).toHaveLength(2);
    expect(text.match(/hx-trigger="change"/g)).toHaveLength(2);
    expect(text.match(/hx-swap="none"/g)).toHaveLength(4);
    expect(text).toContain('id="due-date-dialog"');
    expect(text).toContain("<legend>サブタスク</legend>");
    expect(text).toContain('<a href="/all">戻る</a>');
  });

  it("shows a due date dialog with the current due date", async () => {
    const id = await createTodoWithDueDate(
      cookie,
      `due dialog ${crypto.randomUUID()}`,
      "2026-12-10",
    );
    const res = await app.request(`/todos/${id}/edit?returnTo=%2Fall`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('id="due-date-section"');
    expect(text).toContain("締め切り日：2026-12-10");
    expect(text.indexOf('id="due-date-section"')).toBeGreaterThan(
      text.indexOf('aria-label="今日の予定"'),
    );
    expect(text.indexOf('id="due-date-section"')).toBeLessThan(
      text.indexOf('name="memo"'),
    );
    expect(text).toContain('id="due-date-dialog"');
    expect(text).toContain('closedby="any"');
    expect(text).toContain('commandfor="due-date-dialog"');
    expect(text).toContain('id="due-date-error"');
    expect(text).toContain(`hx-post="/todos/${id}/edit/due-date"`);
    expect(text).toContain('hx-target="#due-date-error"');
    expect(text).toContain('name="dueDate"');
    expect(text).toContain('value="2026-12-10"');
    expect(text).toContain('name="recurrenceInterval"');
    expect(text).toContain('aria-label="繰り返しの間隔"');
    expect(text).toContain('name="recurrenceUnit"');
    expect(text).toContain('aria-label="繰り返しの単位"');
    expect(text).toMatch(/<option value=""[^>]*>なし<\/option>/);
    expect(text).toContain('name="recurrenceWeekdays"');
    expect(text).not.toContain("data-recurrence-unit");
    expect(text).not.toContain("data-recurrence-weekdays");
    expect(text).not.toMatch(
      /<fieldset[^>]*hidden[^>]*>\s*<legend>繰り返し曜日/,
    );
    expect(text.indexOf('name="dueDate"')).toBeLessThan(
      text.indexOf('name="recurrenceInterval"'),
    );
    expect(text.indexOf('name="recurrenceInterval"')).toBeLessThan(
      text.indexOf('name="recurrenceUnit"'),
    );
    expect(text.indexOf('name="recurrenceUnit"')).toBeLessThan(
      text.indexOf('name="recurrenceWeekdays"'),
    );
  });

  it("shows the saved recurrence as editable inputs in the due date dialog", async () => {
    const id = await createTodoWithWeeklyRecurrence(
      cookie,
      `due recurrence ${crypto.randomUUID()}`,
      "2026-12-10",
      "4",
    );
    const res = await app.request(`/todos/${id}/edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toMatch(/name="recurrenceInterval"[^>]*value="1"/);
    expect(text).toMatch(/<option value="week"[^>]*selected/);
    expect(text).toMatch(/name="recurrenceWeekdays" value="4"[^>]*checked/);
  });

  it("shows subtasks in order with their done state", async () => {
    const firstTitle = `first subtask ${crypto.randomUUID()}`;
    const secondTitle = `second subtask ${crypto.randomUUID()}`;
    const { todoId: id, subtaskIds: ids } = await createTodoWithSubtasks(
      cookie,
      `with subtasks ${crypto.randomUUID()}`,
      [firstTitle, secondTitle],
    );
    const marked = await app.request(`/todos/${id}/subtasks/${ids[0]}/toggle`, {
      method: "POST",
      headers: { cookie },
    });
    expect(marked.status).toBe(200);

    const res = await app.request(`/todos/${id}/edit?returnTo=%2Fall`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("<legend>サブタスク</legend>");
    expect(text).toContain(firstTitle);
    expect(text).toContain(secondTitle);
    expect(text.indexOf(firstTitle)).toBeLessThan(text.indexOf(secondTitle));
    expect(text.indexOf('name="memo"')).toBeLessThan(
      text.indexOf("<legend>サブタスク</legend>"),
    );
    expect(text.indexOf("<legend>サブタスク</legend>")).toBeLessThan(
      text.indexOf('commandfor="delete-dialog"'),
    );
    const firstAt = text.indexOf(firstTitle);
    const secondAt = text.indexOf(secondTitle);
    expect(text.slice(text.lastIndexOf("<li", firstAt), firstAt)).toContain(
      "checked",
    );
    expect(
      text.slice(text.lastIndexOf("<li", secondAt), secondAt),
    ).not.toContain("checked");
    expect(text).not.toContain("subtaskTitle_");
    expect(text).not.toContain('name="subtaskId"');
    expect(text).not.toContain('name="newSubtaskTitle"');
  });

  it("confirms deletion in a dialog before posting to /todos/:id/delete", async () => {
    const title = `simple delete ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/edit?returnTo=%2Fall`, {
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('id="delete-dialog"');
    expect(text).toContain('commandfor="delete-dialog"');
    expect(text).toContain('command="show-modal"');
    expect(text).toContain(`action="/todos/${id}/delete?returnTo=%2Fall"`);
    expect(text).toContain('formmethod="dialog"');
    expect(text).toContain(`「${title}」を削除しますか？`);
    expect(text).toContain("キャンセル");
    expect(text).toContain("削除する");
    expect(text.indexOf('name="memo"')).toBeLessThan(
      text.indexOf('commandfor="delete-dialog"'),
    );
    expect(text.indexOf('commandfor="delete-dialog"')).toBeLessThan(
      text.indexOf('<a href="/all">戻る</a>'),
    );
  });

  it("returns 404 for another users todo", async () => {
    const alice = (await createUserSession("Simple Edit Alice")).cookie;
    const bob = (await createUserSession("Simple Edit Bob")).cookie;
    const id = await createTodoId(alice, `secret ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/edit`, {
      headers: { cookie: bob },
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /todos/:id/edit", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Simple Update User")).cookie;
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/edit", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "new title" }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("updates title, memo and list without redirecting and keeps other fields", async () => {
    const id = await createTodoId(cookie, `before ${crypto.randomUUID()}`);
    await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: "before title",
        memo: "old memo",
      }),
    });
    await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ dueDate: "2026-12-10" }),
    });
    const listId = await createListId(cookie, `dest ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        title: "after title",
        memo: "new memo",
        listId: String(listId),
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
    expect(await res.text()).toBe("");

    const dest = await app.request(`/lists/${listId}`, {
      headers: { cookie },
    });
    const destText = await dest.text();
    expect(destText).toContain("after title");

    const text = await editPageText(cookie, id);
    expect(text).toContain("after title");
    expect(text).toContain("new memo");
    expect(text).toContain('value="2026-12-10"');
  });

  it("keeps memo and list when only the title is sent", async () => {
    const id = await createTodoId(cookie, `keep ${crypto.randomUUID()}`);
    await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "t", memo: "keep memo" }),
    });
    const res = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "t2" }),
    });
    expect(res.status).toBe(200);

    const page = await app.request(`/todos/${id}/edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).toContain("t2");
    expect(text).toContain("keep memo");
  });

  it("updates only the memo when only the memo is sent", async () => {
    const title = `keep title ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ memo: "memo only" }),
    });
    expect(res.status).toBe(200);

    const page = await app.request(`/todos/${id}/edit`, {
      headers: { cookie },
    });
    const text = await page.text();
    expect(text).toContain(title);
    expect(text).toContain("memo only");
  });

  it("sets and clears the today plan when isToday is sent", async () => {
    const title = `today toggle ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ dueDate: "2026-12-10" }),
    });

    const checkedParams = new URLSearchParams();
    checkedParams.append("isToday", "false");
    checkedParams.append("isToday", "true");
    const checked = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: checkedParams.toString(),
    });
    expect(checked.status).toBe(200);
    expect(await checked.text()).toBe("");

    const todayPage = await app.request("/", { headers: { cookie } });
    expect(await todayPage.text()).toContain(title);

    const checkedEdit = await app.request(`/todos/${id}/edit`, {
      headers: { cookie },
    });
    const checkedEditText = await checkedEdit.text();
    const checkedInputs = isTodayInputs(checkedEditText);
    expect(checkedInputs).toHaveLength(2);
    expect(checkedInputs[1]).toContain("checked");

    const cleared = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ isToday: "false" }),
    });
    expect(cleared.status).toBe(200);

    const afterClearTodayPage = await app.request("/", {
      headers: { cookie },
    });
    expect(await afterClearTodayPage.text()).not.toContain(title);

    const allPage = await app.request("/all", { headers: { cookie } });
    expect(await allPage.text()).toContain(title);

    expect(await editPageText(cookie, id)).toContain('value="2026-12-10"');
  });

  it("keeps the today plan when only the title is sent", async () => {
    const title = `keep today ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const marked = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ isToday: "true" }),
    });
    expect(marked.status).toBe(200);

    const renamed = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "renamed with today" }),
    });
    expect(renamed.status).toBe(200);

    const todayPage = await app.request("/", { headers: { cookie } });
    expect(await todayPage.text()).toContain("renamed with today");
  });

  it("rejects an unknown list", async () => {
    const title = `stay ${crypto.randomUUID()}`;
    const id = await createTodoId(cookie, title);
    const res = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title, listId: "999999" }),
    });
    expect(res.status).toBe(400);
  });

  it("returns 404 for another users todo", async () => {
    const bob = (await createUserSession("Simple Edit Update Bob")).cookie;
    const id = await createTodoId(cookie, `mine ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/edit`, {
      method: "POST",
      headers: {
        cookie: bob,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formBody({ title: "hacked" }),
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /todos/:id/edit/due-date", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Todo Due Date Dialog User")).cookie;
  });

  it("redirects to /login when unauthenticated", async () => {
    const res = await app.request("/todos/1/edit/due-date", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ dueDate: "2026-12-10" }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("rejects an invalid due date format", async () => {
    const id = await createTodoId(cookie, `bad due ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ dueDate: "2026-02-30" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBeNull();
    const text = await res.text();
    expect(text).toContain('id="due-date-error"');
    expect(text).toContain('role="alert"');
    expect(text).toContain("YYYY-MM-DD");
  });

  it("sets the due date and returns the updated section", async () => {
    const id = await createTodoId(cookie, `set due ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ dueDate: "2026-12-10" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBe("#due-date-section");
    expect(res.headers.get("HX-Reswap")).toBe("outerHTML");
    const text = await res.text();
    expect(text).toContain('id="due-date-section"');
    expect(text).toContain("締め切り日：2026-12-10");
    expect(text).not.toContain('role="alert"');
    expect(await editPageText(cookie, id)).toContain('value="2026-12-10"');
  });

  it("clears the due date when no recurrence is set", async () => {
    const id = await createTodoWithDueDate(
      cookie,
      `clear due ${crypto.randomUUID()}`,
      "2026-12-10",
    );
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ dueDate: "" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBe("#due-date-section");
    const text = await res.text();
    expect(text).toContain("締め切り日：未設定");
    expect(text).not.toContain('value="2026-12-10"');
    expect(await editPageText(cookie, id)).not.toContain('value="2026-12-10"');
  });

  it("rejects clearing the due date when recurrence is set", async () => {
    const id = await createTodoWithWeeklyRecurrence(
      cookie,
      `clear blocked ${crypto.randomUUID()}`,
      "2026-12-10",
      "4",
    );
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ dueDate: "" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBeNull();
    const text = await res.text();
    expect(text).toContain('id="due-date-error"');
    expect(text).toContain('role="alert"');
    expect(text).toContain(
      "繰り返しを設定するには締め切り日を入力してください",
    );
    expect(text).not.toContain('id="due-date-section"');
    expect(await editPageText(cookie, id)).toContain('value="2026-12-10"');
  });

  it("rejects a due date whose weekday is not in the recurrence weekdays", async () => {
    const id = await createTodoWithWeeklyRecurrence(
      cookie,
      `weekday mismatch ${crypto.randomUUID()}`,
      "2026-12-10",
      "4",
    );
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ dueDate: "2026-12-11" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBeNull();
    const text = await res.text();
    expect(text).toContain('role="alert"');
    expect(text).toContain("締め切り日は選択した曜日に合わせてください");
    expect(await editPageText(cookie, id)).toContain('value="2026-12-10"');
  });

  it("sets a weekly recurrence together with the due date", async () => {
    const id = await createTodoWithDueDate(
      cookie,
      `set weekly ${crypto.randomUUID()}`,
      "2026-12-10",
    );
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        dueDate: "2026-12-10",
        recurrenceInterval: "1",
        recurrenceUnit: "week",
        recurrenceWeekdays: "4",
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBe("#due-date-section");
    expect(res.headers.get("HX-Reswap")).toBe("outerHTML");
    const text = await res.text();
    expect(text).toContain('id="due-date-section"');
    expect(text).toContain("締め切り日：2026-12-10");
    expect(text).toMatch(/name="recurrenceInterval"[^>]*value="1"/);
    expect(text).toMatch(/<option value="week"[^>]*selected/);
    expect(text).toMatch(/name="recurrenceWeekdays" value="4"[^>]*checked/);
    const pageText = await editPageText(cookie, id);
    expect(pageText).toMatch(/name="recurrenceInterval"[^>]*value="1"/);
    expect(pageText).toMatch(/<option value="week"[^>]*selected/);
    expect(pageText).toMatch(/name="recurrenceWeekdays" value="4"[^>]*checked/);
  });

  it("updates the due date within the recurrence weekdays", async () => {
    const id = await createTodoWithWeeklyRecurrence(
      cookie,
      `weekday match ${crypto.randomUUID()}`,
      "2026-12-10",
      "4",
    );
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ dueDate: "2026-12-17" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBe("#due-date-section");
    const text = await res.text();
    expect(text).toContain("締め切り日：2026-12-17");
    expect(text).toMatch(/name="recurrenceInterval"[^>]*value="1"/);
    expect(text).toMatch(/<option value="week"[^>]*selected/);
    expect(text).toMatch(/name="recurrenceWeekdays" value="4"[^>]*checked/);
    const pageText = await editPageText(cookie, id);
    expect(pageText).toContain('value="2026-12-17"');
    expect(pageText).toMatch(/name="recurrenceWeekdays" value="4"[^>]*checked/);
    expect(pageText).toContain('value="1"');
  });

  it("sets a daily, monthly or yearly recurrence together with the due date", async () => {
    for (const unit of ["day", "month", "year"]) {
      const id = await createTodoWithDueDate(
        cookie,
        `set ${unit} ${crypto.randomUUID()}`,
        "2026-12-10",
      );
      const res = await app.request(`/todos/${id}/edit/due-date`, {
        method: "POST",
        headers: {
          cookie,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: formBody({
          dueDate: "2026-12-10",
          recurrenceInterval: "2",
          recurrenceUnit: unit,
        }),
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("HX-Retarget")).toBe("#due-date-section");
      const pageText = await editPageText(cookie, id);
      expect(pageText).toMatch(/name="recurrenceInterval"[^>]*value="2"/);
      expect(pageText).toMatch(
        new RegExp(`<option value="${unit}"[^>]*selected`),
      );
    }
  });

  it("rejects a checked weekday for a non-week recurrence unit", async () => {
    const id = await createTodoWithDueDate(
      cookie,
      `weekday on day ${crypto.randomUUID()}`,
      "2026-12-10",
    );
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        dueDate: "2026-12-10",
        recurrenceInterval: "1",
        recurrenceUnit: "day",
        recurrenceWeekdays: "4",
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBeNull();
    const text = await res.text();
    expect(text).toContain('id="due-date-error"');
    expect(text).toContain("繰り返し曜日は週のときのみ設定できます");
    expect(text).not.toContain('id="due-date-section"');
    const pageText = await editPageText(cookie, id);
    expect(pageText).toMatch(/name="recurrenceInterval"[^>]*value=""/);
    expect(pageText).not.toMatch(/<option value="day"[^>]*selected/);
  });

  it("rejects a recurrence interval without a unit", async () => {
    const id = await createTodoWithDueDate(
      cookie,
      `interval only ${crypto.randomUUID()}`,
      "2026-12-10",
    );
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        dueDate: "2026-12-10",
        recurrenceInterval: "1",
        recurrenceUnit: "",
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBeNull();
    const text = await res.text();
    expect(text).toContain("繰り返しの単位を選択してください");
    expect(await editPageText(cookie, id)).toContain('value="2026-12-10"');
  });

  it("rejects a recurrence unit without an interval", async () => {
    const id = await createTodoWithDueDate(
      cookie,
      `unit only ${crypto.randomUUID()}`,
      "2026-12-10",
    );
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        dueDate: "2026-12-10",
        recurrenceInterval: "",
        recurrenceUnit: "day",
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBeNull();
    const text = await res.text();
    expect(text).toContain("繰り返しの間隔を入力してください");
    expect(await editPageText(cookie, id)).toContain('value="2026-12-10"');
  });

  it("rejects clearing the due date while the recurrence fields remain", async () => {
    const id = await createTodoWithWeeklyRecurrence(
      cookie,
      `clear due with fields ${crypto.randomUUID()}`,
      "2026-12-10",
      "4",
    );
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        dueDate: "",
        recurrenceInterval: "1",
        recurrenceUnit: "week",
        recurrenceWeekdays: "4",
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBeNull();
    const text = await res.text();
    expect(text).toContain(
      "繰り返しを設定するには締め切り日を入力してください",
    );
    expect(await editPageText(cookie, id)).toContain('value="2026-12-10"');
  });

  it("clears only the recurrence and keeps the due date", async () => {
    const id = await createTodoWithWeeklyRecurrence(
      cookie,
      `clear recurrence ${crypto.randomUUID()}`,
      "2026-12-10",
      "4",
    );
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        dueDate: "2026-12-10",
        recurrenceInterval: "",
        recurrenceUnit: "",
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBe("#due-date-section");
    const text = await res.text();
    expect(text).toContain("締め切り日：2026-12-10");
    expect(text).toMatch(/name="recurrenceInterval"[^>]*value=""/);
    expect(text).toMatch(/<option value=""[^>]*selected[^>]*>なし/);
    expect(text).not.toMatch(/name="recurrenceWeekdays"[^>]*checked/);
    const pageText = await editPageText(cookie, id);
    expect(pageText).toContain('value="2026-12-10"');
    expect(pageText).toMatch(/name="recurrenceInterval"[^>]*value=""/);
    expect(pageText).not.toMatch(/name="recurrenceWeekdays"[^>]*checked/);
  });

  it("clears both the due date and the recurrence when both are empty", async () => {
    const id = await createTodoWithWeeklyRecurrence(
      cookie,
      `clear both ${crypto.randomUUID()}`,
      "2026-12-10",
      "4",
    );
    const res = await app.request(`/todos/${id}/edit/due-date`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        dueDate: "",
        recurrenceInterval: "",
        recurrenceUnit: "",
      }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("HX-Retarget")).toBe("#due-date-section");
    const text = await res.text();
    expect(text).toContain("締め切り日：未設定");
    const pageText = await editPageText(cookie, id);
    expect(pageText).not.toContain('value="2026-12-10"');
    expect(pageText).toMatch(/name="recurrenceInterval"[^>]*value=""/);
    expect(pageText).not.toMatch(/name="recurrenceWeekdays"[^>]*checked/);
  });
});

describe("GET /all shows the edit link in the todo menu", () => {
  let cookie: string;

  beforeAll(async () => {
    cookie = (await createUserSession("Edit Link User")).cookie;
  });

  it("shows only the edit link", async () => {
    const id = await createTodoId(cookie, `link me ${crypto.randomUUID()}`);
    const res = await app.request("/all", { headers: { cookie } });
    const text = await res.text();
    expect(text).toContain(`popovertarget="todo-menu-${id}"`);
    expect(text).toContain(
      `<a href="/todos/${id}/edit?returnTo=%2Fall" class="menu-item">編集</a>`,
    );
    expect(text).not.toContain(`/todos/${id}/full-edit`);
    expect(text).not.toContain("簡易編集");
  });
});

describe("GET /todos/:id/full-edit", () => {
  it("returns 404", async () => {
    const { cookie } = await createUserSession("Full Edit Gone Get User");
    const id = await createTodoId(cookie, `gone ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/full-edit`, {
      headers: { cookie },
    });
    expect(res.status).toBe(404);
  });
});

describe("POST /todos/:id/full-edit", () => {
  it("returns 404", async () => {
    const { cookie } = await createUserSession("Full Edit Gone Post User");
    const id = await createTodoId(cookie, `gone ${crypto.randomUUID()}`);
    const res = await app.request(`/todos/${id}/full-edit`, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "x" }),
    });
    expect(res.status).toBe(404);
  });
});
