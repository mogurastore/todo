import { describe, expect, it } from "vitest";
import { parseSubtaskTitleOrThrow, validateSubtaskTitle } from "./subtasks";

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
