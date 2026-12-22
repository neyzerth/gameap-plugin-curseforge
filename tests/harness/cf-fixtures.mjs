// Shared CurseForge-shaped fixtures for the backend tests.
//
// The fixtures mirror the real api.curseforge.com/v1 wire shapes (see
// tests/fixtures/cf/ for captured envelopes). Bytes are deterministic so a
// file's sha1 is known upfront, like the real API would publish.

import { createHash } from "node:crypto";

export const CF_BASE = "https://api.curseforge.com/v1";

export function sha1(bytes) {
  return createHash("sha1").update(Buffer.from(bytes)).digest("hex");
}

export function jsonBytes(obj) {
  return new TextEncoder().encode(JSON.stringify(obj));
}

export function contentOf(size, seed = 7) {
  return new Uint8Array(size).map((_, i) => (i * seed) & 0xff);
}

// One CurseForge file record (GET /mods/{id}/files/{fid} -> data).
// `gameVersions` carries loader names too ("NeoForge", "Fabric", …), exactly
// like the real API. `deps` is [[modId, relationType], …].
export function fileFixture({ id, modId, filename, size, gameVersions, deps = [], downloadUrl = null, content = null }) {
  const bytes = content ?? contentOf(size);
  return {
    content: bytes,
    json: {
      id,
      modId,
      gameId: 432,
      isAvailable: true,
      displayName: filename,
      fileName: filename,
      releaseType: 1,
      fileStatus: 4,
      fileLength: bytes.length,
      downloadCount: 1234,
      fileDate: "2026-01-15T10:00:00Z",
      downloadUrl,
      gameVersions,
      hashes: [{ value: sha1(bytes), algo: 1 }],
      dependencies: deps.map(([depModId, relationType]) => ({ modId: depModId, relationType })),
      fileFingerprint: 42424242,
      isServerPack: false,
    },
  };
}

// One CurseForge mod record (GET /mods/{id} -> data).
export function modFixture({ id, name, slug, classId = 6, allowModDistribution = true, latestFiles = [] }) {
  return {
    id,
    gameId: classId === 9137 ? 70216 : 432,
    name,
    slug,
    links: {
      websiteUrl: `https://www.curseforge.com/minecraft/mc-mods/${slug}`,
      wikiUrl: "",
      issuesUrl: "",
      sourceUrl: "",
    },
    summary: `${name} summary`,
    status: 4,
    downloadCount: 4242,
    classId,
    authors: [{ id: 99, name: "Tester", url: "https://www.curseforge.com/members/tester", avatarUrl: "" }],
    logo: { url: "https://media.forgecdn.net/avatars/x.png", thumbnailUrl: "https://media.forgecdn.net/avatars/thumb.png" },
    allowModDistribution,
    dateCreated: "2024-01-01T00:00:00Z",
    dateModified: "2026-01-15T10:00:00Z",
    latestFiles,
  };
}

// Search envelope for one mod with one latest file.
export function searchFixture(mod) {
  return {
    data: [mod],
    pagination: { index: 0, pageSize: 20, resultCount: 1, totalCount: 1 },
  };
}

// /mods/{id}/files envelope (a bare list in data, pagination sibling).
export function filesFixture(files) {
  return {
    data: files,
    pagination: { index: 0, pageSize: 50, resultCount: files.length, totalCount: files.length },
  };
}

// /categories envelope.
export function categoriesFixture(categories) {
  return {
    data: categories,
    pagination: { index: 0, pageSize: 50, resultCount: categories.length, totalCount: categories.length },
  };
}

// Build a fetch handler from a routing table plus range support for file
// byte URLs (the host download path used by downloadVerified).
export function fetchRouter(routes) {
  return (req) => {
    const url = req.url.split("?")[0];
    const entry = routes[url] || routes[req.url];
    if (!entry) {
      return { statusCode: 404, body: jsonBytes({ error: "not found" }) };
    }
    if (entry.file) {
      const range = req.headers && (req.headers["Range"] || req.headers["range"]);
      const total = entry.file;
      if (range) {
        const m = /bytes=(\d+)-(\d+)/.exec(range);
        const start = parseInt(m[1], 10);
        const end = Math.min(parseInt(m[2], 10), total.length - 1);
        return { statusCode: 206, body: total.slice(start, end + 1) };
      }
      return { statusCode: 200, body: total };
    }
    return { statusCode: entry.status || 200, body: entry.body };
  };
}
