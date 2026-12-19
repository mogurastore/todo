import { describe, expect, it } from "vitest";
import { positionAfter, positionBefore } from "./ordering";

describe("positionAfter", () => {
  it("starts a new sequence with a0", () => {
    expect(positionAfter(null)).toBe("a0");
  });

  it("treats a missing value as the start of a sequence", () => {
    expect(positionAfter(undefined)).toBe("a0");
  });

  it("appends after the last key", () => {
    expect(positionAfter("a0")).toBe("a1");
    expect(positionAfter("a1")).toBe("a2");
  });

  it("keeps appended keys in lexicographic order", () => {
    const keys = ["a0", "a1", "a2"].map((key) => positionAfter(key));
    const sorted = [...keys].sort();
    expect(keys).toEqual(sorted);
  });
});

describe("positionBefore", () => {
  it("starts a new sequence with a0", () => {
    expect(positionBefore(null)).toBe("a0");
  });

  it("treats a missing value as the start of a sequence", () => {
    expect(positionBefore(undefined)).toBe("a0");
  });

  it("generates a key before the first key", () => {
    expect(positionBefore("a0") < "a0").toBe(true);
  });

  it("keeps prepended keys in lexicographic order", () => {
    const first = positionBefore(null);
    const second = positionBefore(first);
    const third = positionBefore(second);
    expect([third, second, first]).toEqual([...[third, second, first]].sort());
    expect(third < second).toBe(true);
    expect(second < first).toBe(true);
  });
});
