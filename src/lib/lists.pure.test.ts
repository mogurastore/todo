import { describe, expect, it } from "vitest";
import { validateListForm } from "./lists";

describe("validateListForm", () => {
  it("accepts a normal name and trims outer whitespace", () => {
    expect(validateListForm({ name: "買い物" })).toEqual({
      data: { name: "買い物" },
    });
    expect(validateListForm({ name: "  買い物  " })).toEqual({
      data: { name: "買い物" },
    });
  });

  it("rejects an empty or whitespace-only name and keeps the raw value", () => {
    expect(validateListForm({ name: "" })).toEqual({
      error: "リスト名を入力してください",
      nameValue: "",
    });
    expect(validateListForm({ name: "   " })).toEqual({
      error: "リスト名を入力してください",
      nameValue: "   ",
    });
  });

  it("rejects a missing or non-string name", () => {
    expect(validateListForm({})).toEqual({
      error: "リスト名を入力してください",
      nameValue: "",
    });
    expect(validateListForm(null)).toEqual({
      error: "リスト名を入力してください",
      nameValue: "",
    });
    expect(validateListForm({ name: 123 })).toEqual({
      error: "リスト名を入力してください",
      nameValue: "",
    });
  });

  it("accepts a name of exactly 200 characters", () => {
    const name = "a".repeat(200);
    expect(validateListForm({ name })).toEqual({ data: { name } });
  });

  it("rejects a name longer than 200 characters and keeps the raw value", () => {
    const name = "a".repeat(201);
    const result = validateListForm({ name });
    expect("error" in result && result.error).toContain(
      "リスト名は200文字以内",
    );
    expect("error" in result && result.nameValue).toBe(name);
  });

  it("keeps the first value when the name arrives as a list", () => {
    expect(validateListForm({ name: ["買い物", "仕事"] })).toEqual({
      error: "リスト名を入力してください",
      nameValue: "買い物",
    });
  });
});
