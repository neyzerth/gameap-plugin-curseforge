import { describe, it, expect } from "vitest";
import { formatNumber, formatBytes, timeAgo } from "../lib/format";
import { apiErrorMessage } from "../api/plugin";

describe("formatNumber", () => {
  it("abbreviates thousands and millions", () => {
    expect(formatNumber(0)).toBe("0");
    expect(formatNumber(999)).toBe("999");
    expect(formatNumber(1500)).toBe("1.5K");
    expect(formatNumber(2_300_000)).toBe("2.3M");
    expect(formatNumber(undefined)).toBe("0");
  });
});

describe("formatBytes", () => {
  it("scales units", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});

describe("timeAgo", () => {
  it("returns a relative string for a recent time", () => {
    const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
    expect(timeAgo(oneHourAgo)).toMatch(/hour|hr/i);
  });
  it("handles unix seconds and empty input", () => {
    expect(timeAgo(0)).toBe("");
    expect(timeAgo(null)).toBe("");
    expect(timeAgo(Math.floor(Date.now() / 1000) - 120)).toMatch(/minute|min/i);
  });
});

describe("apiErrorMessage", () => {
  it("prefers the backend message", () => {
    const err = { response: { data: { code: "MOD_TOO_LARGE", message: "too big" } } };
    expect(apiErrorMessage(err, "fallback")).toBe("too big");
  });
  it("falls back when no message", () => {
    expect(apiErrorMessage(new Error("boom"), "fallback")).toBe("fallback");
    expect(apiErrorMessage({}, "fallback")).toBe("fallback");
  });
});
