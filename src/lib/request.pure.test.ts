import type { Context } from "hono";
import { describe, expect, it } from "vitest";
import {
  parseCheckbox,
  parseListIdFromReturnTo,
  parseNumericId,
  resolveReturnTo,
  resolveReturnToFromRequest,
  toStringList,
} from "./request";

describe("parseNumericId", () => {
  it("parses a plain digit string", () => {
    expect(parseNumericId("123")).toBe(123);
    expect(parseNumericId("0")).toBe(0);
    expect(parseNumericId("007")).toBe(7);
  });

  it("returns null for anything that is not all digits", () => {
    expect(parseNumericId("")).toBeNull();
    expect(parseNumericId("abc")).toBeNull();
    expect(parseNumericId("12a")).toBeNull();
    expect(parseNumericId("-1")).toBeNull();
    expect(parseNumericId("1.5")).toBeNull();
  });

  it("returns null beyond the safe integer range", () => {
    expect(parseNumericId("9007199254740993")).toBeNull();
  });
});

describe("parseListIdFromReturnTo", () => {
  it("parses a list path", () => {
    expect(parseListIdFromReturnTo("/lists/42")).toBe(42);
  });

  it("returns null for anything else", () => {
    expect(parseListIdFromReturnTo("/lists/abc")).toBeNull();
    expect(parseListIdFromReturnTo("/lists/42/")).toBeNull();
    expect(parseListIdFromReturnTo("/lists/")).toBeNull();
    expect(parseListIdFromReturnTo("/all")).toBeNull();
    expect(parseListIdFromReturnTo("")).toBeNull();
    expect(parseListIdFromReturnTo("/lists/9999999999999999999")).toBeNull();
  });
});

describe("parseCheckbox", () => {
  it("treats true and the checked string values as true", () => {
    expect(parseCheckbox(true)).toBe(true);
    expect(parseCheckbox("on")).toBe(true);
    expect(parseCheckbox("true")).toBe(true);
    expect(parseCheckbox("1")).toBe(true);
  });

  it("treats everything else as false", () => {
    expect(parseCheckbox(false)).toBe(false);
    expect(parseCheckbox(undefined)).toBe(false);
    expect(parseCheckbox(null)).toBe(false);
    expect(parseCheckbox("false")).toBe(false);
    expect(parseCheckbox("")).toBe(false);
    expect(parseCheckbox(1)).toBe(false);
  });
});

describe("toStringList", () => {
  it("returns an empty list for missing values", () => {
    expect(toStringList(undefined)).toEqual([]);
    expect(toStringList(null)).toEqual([]);
  });

  it("wraps a single string and keeps string lists", () => {
    expect(toStringList("a")).toEqual(["a"]);
    expect(toStringList(["a", "b"])).toEqual(["a", "b"]);
  });

  it("stringifies integer numbers and skips other values", () => {
    expect(toStringList([1, 2])).toEqual(["1", "2"]);
    expect(toStringList(["a", 3, 1.5, true, null])).toEqual(["a", "3"]);
  });
});

describe("resolveReturnTo", () => {
  it("keeps the valid return targets", () => {
    expect(resolveReturnTo("/")).toBe("/");
    expect(resolveReturnTo("/all")).toBe("/all");
    expect(resolveReturnTo("/lists/7")).toBe("/lists/7");
  });

  it("falls back to / for anything else", () => {
    expect(resolveReturnTo(undefined)).toBe("/");
    expect(resolveReturnTo(123)).toBe("/");
    expect(resolveReturnTo("/unknown")).toBe("/");
    expect(resolveReturnTo("https://evil.example/")).toBe("/");
    expect(resolveReturnTo("/lists/abc")).toBe("/");
  });
});

describe("resolveReturnToFromRequest", () => {
  function contextWithReturnTo(value: string | undefined): Context {
    return {
      req: {
        query: (name: string) => (name === "returnTo" ? value : undefined),
      },
    } as unknown as Context;
  }

  it("keeps a valid returnTo query", () => {
    expect(resolveReturnToFromRequest(contextWithReturnTo("/all"))).toBe(
      "/all",
    );
    expect(resolveReturnToFromRequest(contextWithReturnTo("/lists/7"))).toBe(
      "/lists/7",
    );
  });

  it("falls back to / for a missing or invalid query", () => {
    expect(resolveReturnToFromRequest(contextWithReturnTo(undefined))).toBe(
      "/",
    );
    expect(resolveReturnToFromRequest(contextWithReturnTo("/unknown"))).toBe(
      "/",
    );
  });
});
