import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { loadPlugin } from "./harness/instantiate.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const distJs = resolve(here, "..", "frontend", "dist", "plugin.js");

// Runs only when the frontend has been built (as it is in CI before the backend).
describe.skipIf(!existsSync(distJs))("frontend bundle embedding", () => {
  it("round-trips the compiled bundle through get_frontend_bundle", async () => {
    const p = await loadPlugin();
    const fb = p.getFrontendBundle();
    const expected = readFileSync(distJs);
    expect(fb.hasBundle).toBe(true);
    expect(Buffer.from(fb.bundle).equals(expected)).toBe(true);
  });

  it("wraps the whole bundle in an IIFE returning the plugin definition", async () => {
    // The panel concatenates every plugin's bundle into one module
    // (/plugins.js). Without the IIFE, minified top-level names collide
    // ("Identifier 'o' has already been declared") and the loader gives up
    // on the whole file — including this plugin's menu item.
    const code = readFileSync(distJs, "utf8");
    expect(code.startsWith("const curseForgePlugin = (function() {")).toBe(true);
    expect(code.trimEnd().endsWith("export { curseForgePlugin };")).toBe(true);
    // The returned internal name is Rollup-generated ($0, $1, …); assert the
    // shape rather than the literal.
    expect(code).toMatch(/return [A-Za-z_$][\w$]*;\n\}\)\(\);/);
  });
});
