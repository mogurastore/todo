import { describe, expect, it } from "vitest";
import { groupPlanCandidates } from "./plan";
import type { Todo } from "./todos";

const TODAY = "2026-12-10";

function todo(overrides: Partial<Todo> & { id: number; title: string }): Todo {
  return {
    listId: 1,
    memo: null,
    dueDate: null,
    focusDate: null,
    recurrenceInterval: null,
    recurrenceUnit: null,
    recurrenceWeekdays: null,
    spawnedFromId: null,
    position: "a0",
    isDone: false,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  };
}

describe("groupPlanCandidates", () => {
  it("routes yesterday focus to carryover", () => {
    const todos = [todo({ id: 1, title: "carry", focusDate: "2026-12-09" })];
    const groups = groupPlanCandidates(todos, TODAY);
    expect(groups.carryover.map((t) => t.title)).toEqual(["carry"]);
    expect(groups.byDueDate).toEqual([]);
    expect(groups.recent).toEqual([]);
  });

  it("sorts candidates with due dates by due date", () => {
    const todos = [
      todo({ id: 1, title: "late", dueDate: "2026-12-20" }),
      todo({ id: 2, title: "early", dueDate: "2026-12-11" }),
    ];
    const groups = groupPlanCandidates(todos, TODAY);
    expect(groups.byDueDate.map((t) => t.title)).toEqual(["early", "late"]);
    expect(groups.carryover).toEqual([]);
    expect(groups.recent).toEqual([]);
  });

  it("sorts candidates without due dates newest first", () => {
    const todos = [
      todo({ id: 1, title: "old" }),
      todo({ id: 3, title: "new" }),
      todo({ id: 2, title: "mid" }),
    ];
    const groups = groupPlanCandidates(todos, TODAY);
    expect(groups.recent.map((t) => t.title)).toEqual(["new", "mid", "old"]);
    expect(groups.carryover).toEqual([]);
    expect(groups.byDueDate).toEqual([]);
  });

  it("prefers carryover without duplicates", () => {
    const todos = [
      todo({
        id: 1,
        title: "carry-with-due",
        focusDate: "2026-12-09",
        dueDate: "2026-12-11",
      }),
      todo({ id: 2, title: "due-only", dueDate: "2026-12-11" }),
      todo({ id: 3, title: "recent-only" }),
    ];
    const groups = groupPlanCandidates(todos, TODAY);
    expect(groups.carryover.map((t) => t.title)).toEqual(["carry-with-due"]);
    expect(groups.byDueDate.map((t) => t.title)).toEqual(["due-only"]);
    expect(groups.recent.map((t) => t.title)).toEqual(["recent-only"]);
  });

  it("excludes focus older than yesterday from carryover", () => {
    const todos = [
      todo({ id: 1, title: "two-days-ago", focusDate: "2026-12-08" }),
      todo({
        id: 2,
        title: "two-days-ago-with-due",
        focusDate: "2026-12-08",
        dueDate: "2026-12-11",
      }),
    ];
    const groups = groupPlanCandidates(todos, TODAY);
    expect(groups.carryover).toEqual([]);
    expect(groups.byDueDate.map((t) => t.title)).toEqual([
      "two-days-ago-with-due",
    ]);
    expect(groups.recent.map((t) => t.title)).toEqual(["two-days-ago"]);
  });

  it("limits due-date candidates to five nearest", () => {
    const todos = [1, 2, 3, 4, 5, 6, 7].map((n) =>
      todo({
        id: n,
        title: `due-${n}`,
        dueDate: `2026-12-${String(10 + n).padStart(2, "0")}`,
      }),
    );
    const groups = groupPlanCandidates(todos, TODAY);
    expect(groups.byDueDate.map((t) => t.title)).toEqual([
      "due-1",
      "due-2",
      "due-3",
      "due-4",
      "due-5",
    ]);
  });

  it("breaks same-date ties by id", () => {
    const todos = [
      todo({ id: 3, title: "due-third", dueDate: "2026-12-11" }),
      todo({ id: 1, title: "due-first", dueDate: "2026-12-11" }),
      todo({ id: 2, title: "due-second", dueDate: "2026-12-11" }),
    ];
    const groups = groupPlanCandidates(todos, TODAY);
    expect(groups.byDueDate.map((t) => t.title)).toEqual([
      "due-first",
      "due-second",
      "due-third",
    ]);
  });
});
