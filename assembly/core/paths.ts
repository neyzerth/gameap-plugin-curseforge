// Path joining and mod filename sanitization.

export function joinPath(a: string, b: string): string {
  if (a.length == 0) {
    return b;
  }
  if (b.length == 0) {
    return a;
  }
  const aEnds = a.charCodeAt(a.length - 1) == 0x2f;
  const bStarts = b.charCodeAt(0) == 0x2f;
  if (aEnds && bStarts) {
    return a + b.substr(1);
  }
  if (!aEnds && !bStarts) {
    return a + "/" + b;
  }
  return a + b;
}

// Reserved suffix appended to disabled mods, and the temp suffix used during updates.
export const DISABLED_SUFFIX: string = ".disabled";
export const TMP_SUFFIX: string = ".gameap-tmp";

// Validate a provided filename before it is used as a path component.
// Returns the basename on success, or "" if the name is unsafe. The
// empty-string result is unambiguous because a valid mod filename always
// ends in ".jar" (Minecraft) or ".zip" (Hytale).
export function sanitizeFileName(name: string): string {
  const n = name.length;
  if (n == 0 || n > 200) {
    return "";
  }
  if (name.charCodeAt(0) == 0x2e) {
    return ""; // leading dot (covers "." and "..")
  }
  for (let i = 0; i < n; i++) {
    const c = name.charCodeAt(i);
    if (c == 0x2f || c == 0x5c) {
      return ""; // path separators
    }
    if (c < 0x20 || c == 0x7f) {
      return ""; // control characters
    }
  }
  const lower = name.toLowerCase();
  if (!lower.endsWith(".jar") && !lower.endsWith(".zip")) {
    return "";
  }
  if (lower.endsWith(DISABLED_SUFFIX) || lower.endsWith(TMP_SUFFIX)) {
    return "";
  }
  return name;
}

// Accepted charset for a Modrinth project id or slug used as a path segment.
export function isValidProjectRef(ref: string): bool {
  const n = ref.length;
  if (n == 0 || n > 64) {
    return false;
  }
  for (let i = 0; i < n; i++) {
    const c = ref.charCodeAt(i);
    const ok =
      (c >= 0x30 && c <= 0x39) ||
      (c >= 0x41 && c <= 0x5a) ||
      (c >= 0x61 && c <= 0x7a) ||
      c == 0x2d ||
      c == 0x5f;
    if (!ok) {
      return false;
    }
  }
  return true;
}
