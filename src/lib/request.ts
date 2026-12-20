import type { Context } from "hono";

export type ReturnTo = "/" | "/all" | `/lists/${number}`;

export function parseListIdFromReturnTo(value: string): number | null {
  const m = /^\/lists\/(\d+)$/.exec(value);
  if (!m) {
    return null;
  }
  return parseNumericId(m[1]);
}

export function parseNumericId(param: string): number | null {
  if (!/^\d+$/.test(param)) {
    return null;
  }
  const id = Number(param);
  return Number.isSafeInteger(id) ? id : null;
}

export function parseCheckbox(value: unknown): boolean {
  if (value === true) {
    return true;
  }
  if (typeof value !== "string") {
    return false;
  }
  return value === "on" || value === "true" || value === "1";
}

export function firstStringValue(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    const first = value[0];
    return typeof first === "string" ? first : "";
  }
  return "";
}

export function toStringList(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  const list = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  for (const item of list) {
    if (typeof item === "string") {
      out.push(item);
    } else if (typeof item === "number" && Number.isInteger(item)) {
      out.push(String(item));
    }
  }
  return out;
}

export function resolveReturnTo(value: unknown): ReturnTo {
  if (value === "/all" || value === "/") {
    return value;
  }
  if (typeof value === "string" && parseListIdFromReturnTo(value) !== null) {
    return value as ReturnTo;
  }
  return "/";
}

export function resolveReturnToFromRequest(c: Context): ReturnTo {
  const fromQuery = c.req.query("returnTo");
  if (fromQuery === "/all" || fromQuery === "/") {
    return fromQuery;
  }
  if (
    typeof fromQuery === "string" &&
    parseListIdFromReturnTo(fromQuery) !== null
  ) {
    return fromQuery as ReturnTo;
  }
  return "/";
}
