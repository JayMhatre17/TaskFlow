import { describe, expect, it } from "vitest";
import {
  getSessionCookieOptions,
  getSessionCookieSecurityOptions,
} from "../src/config/session-cookie.js";

describe("session cookie configuration", () => {
  it("uses secure, HTTP-only same-origin proxy cookie settings in production", () => {
    expect(getSessionCookieOptions("production")).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  });

  it("preserves development cookie security and logout expiry behavior", () => {
    expect(getSessionCookieOptions("development").secure).toBe(false);
    expect(getSessionCookieSecurityOptions("test")).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: "lax",
      path: "/",
    });
  });
});
