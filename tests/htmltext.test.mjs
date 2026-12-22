import { describe, it, expect } from "vitest";
import { loadPlugin } from "./harness/instantiate.mjs";

// CurseForge mod descriptions are author HTML. The backend strips them to
// plain text (core/htmltext.ts) and the frontend renders text only, so no
// markup — script, style, handlers, iframes — may survive the strip.
describe("htmltext: author HTML -> plain text", () => {
  it("strips tags, decodes entities and keeps paragraph breaks", async () => {
    const p = await loadPlugin();
    const html =
      '<p>Hello <strong>world</strong> &amp; friends</p><p>Second&nbsp;line<br/>third</p>';
    expect(p.testHtmlText(html)).toBe("Hello world & friends\n\nSecond line\nthird");
  });

  it("drops script/style bodies and comments entirely", async () => {
    const p = await loadPlugin();
    const html =
      'a<script>alert("x")</script>b<style>.x{color:red}</style><!-- hidden -->c';
    expect(p.testHtmlText(html)).toBe("abc");
  });

  it("never lets handler attributes or iframes through as markup", async () => {
    const p = await loadPlugin();
    const html = '<img src=x onerror=alert(1)>ok<iframe src="https://evil.example"></iframe>';
    const out = p.testHtmlText(html);
    expect(out).toBe("ok");
    expect(out).not.toContain("<");
    expect(out).not.toContain("onerror");
  });

  it("decodes numeric entities and leaves a bare < alone", async () => {
    const p = await loadPlugin();
    expect(p.testHtmlText("1 &lt; 2 &#65;&#x42; &unknown;")).toBe("1 < 2 AB &unknown;");
  });

  it("collapses runs of blank lines", async () => {
    const p = await loadPlugin();
    expect(p.testHtmlText("<p>a</p><p></p><p></p><p>b</p>")).toBe("a\n\nb");
  });
});
