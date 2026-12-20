import { describe, expect, it } from "vitest";
import MarkdownIt from "markdown-it";
import DOMPurify from "dompurify";
import katex from "katex";

// Stage 1.3 dependency regression: markdown-it / DOMPurify / KaTeX
// patched versions must keep rendering and sanitizing identically.
describe("markdown-it + DOMPurify + KaTeX (Stage 1.3)", () => {
  it("renders markdown to HTML", () => {
    const md = new MarkdownIt();
    const html = md.render("# Title\n\n- one\n- **two**\n");
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<strong>two</strong>");
  });
  it("DOMPurify strips script/event handlers, keeps safe markup", () => {
    const dirty =
      '<p onclick="alert(1)">hi</p><script>alert(2)</script>' +
      '<a href="javascript:alert(3)">x</a><strong>ok</strong>';
    const clean = DOMPurify.sanitize(dirty);
    expect(clean).not.toContain("script");
    expect(clean).not.toContain("onclick");
    expect(clean).not.toContain("javascript:");
    expect(clean).toContain("<strong>ok</strong>");
  });
  it("KaTeX renders math, invalid latex throws for caller fallback", () => {
    const html = katex.renderToString("x^2 + y^2 = z^2", { throwOnError: true });
    expect(html).toContain("katex");
    expect(() => katex.renderToString("\\invalidcmd{", { throwOnError: true })).toThrow();
  });
});
