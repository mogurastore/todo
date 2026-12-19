import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { TEST_SECRET } from "../test/env";
import { createAuth, required, resolveSecret } from "./auth";

describe("resolveSecret", () => {
  it("throws when secret is missing", () => {
    expect(() => resolveSecret(undefined)).toThrowError(/BETTER_AUTH_SECRET/);
  });

  it.each([
    "replace-with-openssl-rand-base64-32",
    "test-secret-for-local-dev-only-32-chars!!",
  ])("throws on forbidden secret %s", (secret) => {
    expect(() => resolveSecret(secret)).toThrowError(/BETTER_AUTH_SECRET/);
  });

  it("returns a real secret", () => {
    expect(resolveSecret(TEST_SECRET)).toBe(TEST_SECRET);
  });
});

describe("required", () => {
  it("throws with the variable name when missing", () => {
    expect(() => required(undefined, "DISCORD_CLIENT_ID")).toThrowError(
      /DISCORD_CLIENT_ID/,
    );
  });

  it("returns the value when set", () => {
    expect(required("x", "DISCORD_CLIENT_ID")).toBe("x");
  });
});
describe("createAuth", () => {
  it("exposes handler and api", () => {
    const auth = createAuth(env);
    expect(auth.handler).toBeDefined();
    expect(auth.api).toBeDefined();
  });

  it("uses serial IDs", () => {
    const auth = createAuth(env);
    expect(auth.options.advanced?.database?.generateId).toBe("serial");
  });
});
