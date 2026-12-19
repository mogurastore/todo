import { describe, expect, it } from "vitest";
import {
  parseSubtaskTitleOrThrow,
  type Subtask,
  validateSubtaskBulk,
  validateSubtaskTitle,
} from "./subtasks";

function existingSubtask(id: number, title: string): Subtask {
  return {
    id,
    todoId: 1,
    title,
    position: "a0",
    isDone: false,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
  };
}
describe("validateSubtaskTitle", () => {
  it("accepts a normal title", () => {
    expect(validateSubtaskTitle({ title: "buy milk" })).toEqual({
      data: { title: "buy milk" },
    });
  });

  it("rejects an empty title", () => {
    const result = validateSubtaskTitle({ title: "   " });
    expect("error" in result && result.error).toContain(
      "タイトルを入力してください",
    );
  });

  it("rejects a title longer than 200 characters", () => {
    const result = validateSubtaskTitle({ title: "a".repeat(201) });
    expect("error" in result && result.error).toContain("200文字以内");
  });
});

describe("validateSubtaskBulk", () => {
  it("returns no updates or creates for an empty body", () => {
    expect(validateSubtaskBulk({}, [])).toEqual({
      data: { updates: [], creates: [] },
    });
    expect(validateSubtaskBulk({}, [existingSubtask(1, "existing")])).toEqual({
      data: { updates: [], creates: [] },
    });
  });

  it("parses updates with trimmed titles and checkbox states in input order", () => {
    const existing = [
      existingSubtask(1, "first"),
      existingSubtask(2, "second"),
    ];
    const result = validateSubtaskBulk(
      {
        subtaskId: ["2", "1"],
        subtaskTitle_2: "  renamed  ",
        subtaskDone_2: "on",
        subtaskTitle_1: "first",
        subtaskDelete_1: "on",
      },
      existing,
    );
    expect(result).toEqual({
      data: {
        updates: [
          { id: 2, title: "renamed", isDone: true, destroy: false },
          { id: 1, title: "first", isDone: false, destroy: true },
        ],
        creates: [],
      },
    });
  });

  it("accepts a single subtask id as a plain string", () => {
    const result = validateSubtaskBulk(
      { subtaskId: "1", subtaskTitle_1: "renamed" },
      [existingSubtask(1, "first")],
    );
    expect(result).toEqual({
      data: {
        updates: [{ id: 1, title: "renamed", isDone: false, destroy: false }],
        creates: [],
      },
    });
  });

  it("creates new subtasks skipping blank titles and trimming the rest", () => {
    const result = validateSubtaskBulk(
      { newSubtaskTitle: ["  new one  ", "", "   ", "second"] },
      [],
    );
    expect(result).toEqual({
      data: {
        updates: [],
        creates: [{ title: "new one" }, { title: "second" }],
      },
    });
    expect(validateSubtaskBulk({ newSubtaskTitle: "solo" }, [])).toEqual({
      data: { updates: [], creates: [{ title: "solo" }] },
    });
  });

  it("rejects an unknown subtask id and keeps the new titles for re-rendering", () => {
    const result = validateSubtaskBulk(
      {
        subtaskId: ["999"],
        subtaskTitle_999: "ghost",
        newSubtaskTitle: ["new one"],
      },
      [existingSubtask(1, "first")],
    );
    expect(result).toEqual({
      error: "サブタスクが見つかりません",
      rows: [],
      newSubtaskTitles: ["new one"],
    });
  });

  it("rejects a non-numeric subtask id", () => {
    const result = validateSubtaskBulk(
      { subtaskId: ["abc"], subtaskTitle_abc: "ghost" },
      [existingSubtask(1, "first")],
    );
    expect(result).toEqual({
      error: "サブタスクが見つかりません",
      rows: [],
      newSubtaskTitles: [],
    });
  });

  it("rejects a duplicated subtask id", () => {
    const result = validateSubtaskBulk(
      {
        subtaskId: ["1", "1"],
        subtaskTitle_1: "first",
      },
      [existingSubtask(1, "first")],
    );
    expect(result).toEqual({
      error: "サブタスクが見つかりません",
      rows: [{ id: 1, title: "first", isDone: false, destroy: false }],
      newSubtaskTitles: [],
    });
  });

  it("rejects an empty title for an existing subtask and keeps the raw row", () => {
    const result = validateSubtaskBulk(
      {
        subtaskId: ["1"],
        subtaskTitle_1: "   ",
        subtaskDone_1: "on",
        newSubtaskTitle: ["new one", ""],
      },
      [existingSubtask(1, "first")],
    );
    expect(result).toEqual({
      error: "タイトルを入力してください",
      rows: [{ id: 1, title: "   ", isDone: true, destroy: false }],
      newSubtaskTitles: ["new one", ""],
    });
  });

  it("rejects a missing title for an existing subtask", () => {
    const result = validateSubtaskBulk({ subtaskId: ["1"] }, [
      existingSubtask(1, "first"),
    ]);
    expect(result).toEqual({
      error: "タイトルを入力してください",
      rows: [{ id: 1, title: "", isDone: false, destroy: false }],
      newSubtaskTitles: [],
    });
  });

  it("rejects a blank title even when the subtask is marked for destruction", () => {
    const result = validateSubtaskBulk(
      { subtaskId: ["1"], subtaskTitle_1: "   ", subtaskDelete_1: "on" },
      [existingSubtask(1, "first")],
    );
    expect(result).toEqual({
      error: "タイトルを入力してください",
      rows: [{ id: 1, title: "   ", isDone: false, destroy: true }],
      newSubtaskTitles: [],
    });
  });

  it("rejects a title longer than 200 characters for an existing subtask", () => {
    const longTitle = "a".repeat(201);
    const result = validateSubtaskBulk(
      { subtaskId: ["1"], subtaskTitle_1: longTitle },
      [existingSubtask(1, "first")],
    );
    expect(result).toEqual({
      error: "タイトルは200文字以内で入力してください",
      rows: [{ id: 1, title: longTitle, isDone: false, destroy: false }],
      newSubtaskTitles: [],
    });
  });

  it("rejects a new subtask title longer than 200 characters after earlier updates", () => {
    const longTitle = "b".repeat(201);
    const result = validateSubtaskBulk(
      {
        subtaskId: ["1"],
        subtaskTitle_1: "renamed",
        newSubtaskTitle: ["ok", longTitle],
      },
      [existingSubtask(1, "first")],
    );
    expect(result).toEqual({
      error: "タイトルは200文字以内で入力してください",
      rows: [{ id: 1, title: "renamed", isDone: false, destroy: false }],
      newSubtaskTitles: ["ok", longTitle],
    });
  });
});

describe("parseSubtaskTitleOrThrow", () => {
  it("returns the trimmed title", () => {
    expect(parseSubtaskTitleOrThrow("  buy milk  ")).toBe("buy milk");
  });

  it("throws on an empty or too-long title", () => {
    expect(() => parseSubtaskTitleOrThrow("   ")).toThrow(
      "タイトルを入力してください",
    );
    expect(() => parseSubtaskTitleOrThrow("a".repeat(201))).toThrow(
      "200文字以内",
    );
  });
});
