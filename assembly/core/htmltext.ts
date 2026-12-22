// Strip markup from author-supplied HTML (CurseForge descriptions) down to
// plain text the frontend can render with whitespace preserved. This is a
// tokenizer, not a sanitizer for browser HTML: the output is never fed back
// as HTML, so the only job is "no tags survive". Script/style bodies are
// dropped entirely; block tags become newlines; entities are decoded once.
//
// Kept deliberately tiny and dependency-free, like the rest of core/.

function isAsciiLetter(c: i32): bool {
  return (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
}

function isTagNameChar(c: i32): bool {
  return isAsciiLetter(c) || (c >= 0x30 && c <= 0x39);
}

function lower(c: i32): i32 {
  return c >= 0x41 && c <= 0x5a ? c + 0x20 : c;
}

// Tags whose markup implies a line break in the rendered text.
function isBlockTag(name: string): bool {
  const n = name.toLowerCase();
  return (
    n == "p" || n == "div" || n == "br" || n == "li" || n == "ul" || n == "ol" ||
    n == "tr" || n == "blockquote" || n == "h1" || n == "h2" || n == "h3" ||
    n == "h4" || n == "h5" || n == "h6" || n == "hr"
  );
}

function decodeEntity(body: string): string {
  const n = body.toLowerCase();
  if (n == "amp") { return "&"; }
  if (n == "lt") { return "<"; }
  if (n == "gt") { return ">"; }
  if (n == "quot") { return "\""; }
  if (n == "apos" || n == "nbsp") { return " "; }
  if (body.length > 1 && body.charCodeAt(0) == 0x23) { // '#'
    let v: i32 = 0;
    let radix: i32 = 10;
    let start = 1;
    if (body.length > 2 && (body.charCodeAt(1) == 0x78 || body.charCodeAt(1) == 0x58)) { // x/X
      radix = 16;
      start = 2;
    }
    if (start >= body.length) {
      return "";
    }
    for (let i = start; i < body.length; i++) {
      const c = body.charCodeAt(i);
      let d: i32 = -1;
      if (c >= 0x30 && c <= 0x39) { d = c - 0x30; }
      else if (radix == 16 && c >= 0x61 && c <= 0x66) { d = c - 0x61 + 10; }
      else if (radix == 16 && c >= 0x41 && c <= 0x46) { d = c - 0x41 + 10; }
      if (d < 0 || d >= radix) {
        return "";
      }
      v = v * radix + d;
      if (v > 0x10ffff) {
        return "";
      }
    }
    if (v == 0) {
      return "";
    }
    return String.fromCodePoint(v);
  }
  return "";
}

export function stripHtmlToText(html: string): string {
  const out = new Array<string>();
  const n = html.length;
  let i: i32 = 0;
  while (i < n) {
    const c = html.charCodeAt(i);
    if (c == 0x3c) { // '<'
      // Comment <!-- ... -->
      if (i + 3 < n && html.charCodeAt(i + 1) == 0x21 && html.charCodeAt(i + 2) == 0x2d && html.charCodeAt(i + 3) == 0x2d) {
        const end = html.indexOf("-->", i + 4);
        i = end < 0 ? n : end + 3;
        continue;
      }
      // Declaration / PI <!...> <?...>
      if (i + 1 < n && (html.charCodeAt(i + 1) == 0x21 || html.charCodeAt(i + 1) == 0x3f)) {
        const end = html.indexOf(">", i + 2);
        i = end < 0 ? n : end + 1;
        continue;
      }
      let j = i + 1;
      let closing = false;
      if (j < n && html.charCodeAt(j) == 0x2f) { // '/'
        closing = true;
        j++;
      }
      if (j < n && isAsciiLetter(html.charCodeAt(j))) {
        let name = "";
        while (j < n && isTagNameChar(html.charCodeAt(j))) {
          name += String.fromCharCode(lower(html.charCodeAt(j)));
          j++;
        }
        const end = html.indexOf(">", j);
        const after = end < 0 ? n : end + 1;
        if (name == "script" || name == "style") {
          if (!closing) {
            const closeAt = html.toLowerCase().indexOf("</" + name, after);
            if (closeAt < 0) {
              i = n;
            } else {
              const closeEnd = html.indexOf(">", closeAt);
              i = closeEnd < 0 ? n : closeEnd + 1;
            }
          } else {
            i = after;
          }
          continue;
        }
        if (isBlockTag(name)) {
          out.push("\n");
        }
        i = after;
        continue;
      }
      // Not a tag: literal '<'.
      out.push("<");
      i++;
      continue;
    }
    if (c == 0x26) { // '&'
      const semi = html.indexOf(";", i + 1);
      if (semi > i + 1 && semi - i <= 10) {
        const decoded = decodeEntity(html.substr(i + 1, semi - i - 1));
        if (decoded.length != 0) {
          out.push(decoded);
          i = semi + 1;
          continue;
        }
      }
      out.push("&");
      i++;
      continue;
    }
    out.push(String.fromCharCode(c));
    i++;
  }

  // Collapse 3+ blank lines to at most one empty line, and trim the edges.
  let text = out.join("");
  while (text.indexOf("\n\n\n") >= 0) {
    text = text.split("\n\n\n").join("\n\n");
  }
  let start = 0;
  let end = text.length;
  while (start < end) {
    const ch = text.charCodeAt(start);
    if (ch == 0x0a || ch == 0x0d || ch == 0x20 || ch == 0x09) { start++; } else { break; }
  }
  while (end > start) {
    const ch = text.charCodeAt(end - 1);
    if (ch == 0x0a || ch == 0x0d || ch == 0x20 || ch == 0x09) { end--; } else { break; }
  }
  return start == 0 && end == text.length ? text : text.substr(start, end - start);
}
