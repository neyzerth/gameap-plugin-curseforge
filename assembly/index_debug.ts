// Debug build entry: the full ABI surface plus test-only exports the Node harness
// uses to exercise pure helpers directly. The release build (index.ts) never ships
// these.

export * from "./index";

import { packOwned, viewBytes } from "./abi/memory";
import { sha1Hex } from "./core/sha1";
import { base64Decode } from "./core/base64";
import { JsonWriter } from "./json/writer";
import { parseJson, JKind } from "./json/parser";
import {
  parseCategoriesBytes,
  parseFileBytes,
  parseGameBytes,
  parseModBytes,
  parseSearchBytes,
} from "./curseforge/parse";
import {
  fileLoaderNames,
  fileMatchesLoader,
  relationTypeName,
  resolveCfLoader,
} from "./curseforge/loaders";
import { resolveGame, isSupportedGame } from "./catalog/games";
import { stripHtmlToText } from "./core/htmltext";
import { fingerprintOf, Fingerprinter, countFiltered } from "./core/fingerprint";

// __test_sha1(ptr,size) -> packed hex string of the sha1 of the input bytes.
export function __test_sha1(ptr: u32, size: u32): u64 {
  const hex = sha1Hex(viewBytes(ptr, size));
  return packOwned(Uint8Array.wrap(String.UTF8.encode(hex)));
}

// __test_base64(ptr,size) -> packed decoded bytes of the input base64 ASCII.
export function __test_base64(ptr: u32, size: u32): u64 {
  const input = String.UTF8.decode(viewBytes(ptr, size).slice().buffer);
  return packOwned(base64Decode(input));
}

// __test_cf_parse(ptr,size) -> packed JSON summary of a CurseForge envelope.
// Detects mod / file / search / categories / game by shape, mirroring what the
// Fase 3 handlers will read through the same parsers.
export function __test_cf_parse(ptr: u32, size: u32): u64 {
  const bytes = viewBytes(ptr, size);
  const w = new JsonWriter();
  w.beginObj();

  // Envelope detection: every payload has an `id`, a file also parses as a
  // "mod", and categories parse as a "search" (both are {data:[…]}). Order by
  // distinctive keys: array items with classId/gameId are categories, file
  // (fileName+hashes), game (apiStatus+assets), then mod, then search.
  const rootForShape = parseJson(bytes);
  const dataNode = rootForShape !== null ? rootForShape.get("data") : null;
  const hasFileShape = dataNode !== null && dataNode.isObj() && dataNode.get("fileName") !== null && dataNode.get("hashes") !== null;
  const hasGameShape = dataNode !== null && dataNode.isObj() && dataNode.get("apiStatus") !== null && dataNode.get("assets") !== null;
  const hasCategoryShape = dataNode !== null && dataNode.kind == JKind.Arr && dataNode.length() > 0
    && dataNode.at(0) !== null
    && (dataNode.at(0)!.get("parentCategoryId") !== null || dataNode.at(0)!.get("isClass") !== null);

  const search = parseSearchBytes(bytes);
  if (search !== null && search.data.length > 0 && !hasCategoryShape) {
    const m = search.data[0];
    w.key("kind"); w.str("search");
    w.key("count"); w.int(search.data.length);
    w.key("total"); w.int(search.pagination.totalCount);
    w.key("mod_id"); w.str(m.id);
    w.key("mod_name"); w.str(m.name);
    w.key("class_id"); w.int(m.classId);
    w.key("author"); w.str(m.authorName());
    w.key("categories");
    w.beginArr();
    const cats = m.categoryNames();
    for (let i = 0; i < cats.length; i++) { w.str(cats[i]); }
    w.endArr();
    const f = m.latestFiles.length > 0 ? m.latestFiles[0] : null;
    if (f !== null) {
      w.key("file_id"); w.str(f.id);
      w.key("file_name"); w.str(f.fileName);
      w.key("sha1"); w.str(f.sha1());
      w.key("download_url"); w.str(f.downloadUrl);
      w.key("game_versions");
      w.beginArr();
      for (let i = 0; i < f.gameVersions.length; i++) { w.str(f.gameVersions[i]); }
      w.endArr();
      w.key("loader_names");
      w.beginArr();
      const ln = fileLoaderNames(f);
      for (let i = 0; i < ln.length; i++) { w.str(ln[i]); }
      w.endArr();
    }
    w.endObj();
    return packOwned(w.toBytes());
  }

  if (hasFileShape) {
    const file = parseFileBytes(bytes);
    if (file !== null && file.id.length != 0) {
      w.key("kind"); w.str("file");
      w.key("id"); w.str(file.id);
      w.key("mod_id"); w.str(file.modId);
      w.key("file_name"); w.str(file.fileName);
      w.key("sha1"); w.str(file.sha1());
      w.key("size"); w.uint(file.fileLength);
      w.key("release_type"); w.int(file.releaseType);
      w.key("deps");
      w.beginArr();
      for (let i = 0; i < file.dependencies.length; i++) {
        const dep = file.dependencies[i];
        w.beginObj();
        w.key("mod_id"); w.str(dep.modId);
        w.key("relation"); w.str(relationTypeName(dep.relationType));
        w.endObj();
      }
      w.endArr();
      w.endObj();
      return packOwned(w.toBytes());
    }
  }

  if (hasGameShape) {
    const game = parseGameBytes(bytes);
    if (game !== null && game.id != 0) {
      w.key("kind"); w.str("game");
      w.key("id"); w.int(game.id);
      w.key("name"); w.str(game.name);
      w.key("slug"); w.str(game.slug);
      w.endObj();
      return packOwned(w.toBytes());
    }
  }

  const mod = parseModBytes(bytes);
  if (mod !== null && mod.id.length != 0) {
    w.key("kind"); w.str("mod");
    w.key("id"); w.str(mod.id);
    w.key("name"); w.str(mod.name);
    w.key("slug"); w.str(mod.slug);
    w.key("class_id"); w.int(mod.classId);
    w.key("game_id"); w.int(mod.gameId);
    w.key("author"); w.str(mod.authorName());
    w.key("website_url"); w.str(mod.websiteUrl);
    w.key("allow_distribution"); w.bool(mod.allowModDistribution);
    w.key("downloads"); w.uint(mod.downloadCount);
    w.key("latest_file_id"); w.str(mod.latestFiles.length > 0 ? mod.latestFiles[0].id : "");
    w.endObj();
    return packOwned(w.toBytes());
  }

  const cats = parseCategoriesBytes(bytes);
  if (cats !== null && cats.length > 0) {
    w.key("kind"); w.str("categories");
    w.key("count"); w.int(cats.length);
    let roots = 0;
    for (let i = 0; i < cats.length; i++) {
      if (cats[i].isClass) { roots++; }
    }
    w.key("roots"); w.int(roots);
    w.key("first_id"); w.int(cats[0].id);
    w.key("first_name"); w.str(cats[0].name);
    w.endObj();
    return packOwned(w.toBytes());
  }

  w.key("kind"); w.str("unknown");
  w.endObj();
  return packOwned(w.toBytes());
}

// __test_cf_loader(ptr,size) -> packed JSON: resolveCfLoader + fileMatchesLoader
// for the loader name in the input (e.g. "neoforge").
export function __test_cf_loader(ptr: u32, size: u32): u64 {
  const raw = String.UTF8.decode(viewBytes(ptr, size).slice().buffer);
  const spec = resolveCfLoader(raw);
  const w = new JsonWriter();
  w.beginObj();
  if (spec === null) {
    w.key("known"); w.bool(false);
  } else {
    w.key("known"); w.bool(true);
    w.key("loader"); w.str(spec.loader);
    w.key("supported"); w.bool(spec.supported);
    w.key("class_id"); w.int(spec.classId);
    w.key("mod_loader_type"); w.int(spec.modLoaderType);
    w.key("folder"); w.str(spec.folder);
    w.key("loader_names");
    w.beginArr();
    for (let i = 0; i < spec.loaderNames.length; i++) { w.str(spec.loaderNames[i]); }
    w.endArr();
    w.key("matches_neoforge_file");
    w.bool(fileMatchesLoader(spec, ["Client", "1.21.1", "NeoForge", "Server"]));
    w.key("matches_fabric_file");
    w.bool(fileMatchesLoader(spec, ["Fabric", "1.21.1"]));
    w.key("matches_hytale_file");
    w.bool(fileMatchesLoader(spec, ["Early Access"]));
  }
  w.endObj();
  return packOwned(w.toBytes());
}

// __test_cf_game(ptr,size) -> packed JSON: resolveGame/isSupportedGame for the
// panel game code in the input.
export function __test_cf_game(ptr: u32, size: u32): u64 {
  const raw = String.UTF8.decode(viewBytes(ptr, size).slice().buffer);
  const spec = resolveGame(raw);
  const w = new JsonWriter();
  w.beginObj();
  w.key("supported"); w.bool(isSupportedGame(raw));
  if (spec !== null) {
    w.key("code"); w.str(spec.code);
    w.key("cf_game_id"); w.int(spec.cfGameId);
    w.key("mods_class_id"); w.int(spec.modsClassId);
    w.key("folder"); w.str(spec.folder);
    w.key("version_mode"); w.int(spec.versionMode);
    w.key("version_file"); w.str(spec.versionFile);
  }
  w.endObj();
  return packOwned(w.toBytes());
}

// __test_html_text(ptr,size) -> packed plain text with author HTML stripped.
export function __test_html_text(ptr: u32, size: u32): u64 {
  const html = String.UTF8.decode(viewBytes(ptr, size).slice().buffer);
  return packOwned(Uint8Array.wrap(String.UTF8.encode(stripHtmlToText(html))));
}

// __test_cf_fingerprint(ptr,size) -> packed JSON {fingerprint: u32}.
export function __test_cf_fingerprint(ptr: u32, size: u32): u64 {
  const fp = fingerprintOf(viewBytes(ptr, size));
  const w = new JsonWriter();
  w.beginObj();
  w.key("fingerprint"); w.uint(<u64>fp);
  w.endObj();
  return packOwned(w.toBytes());
}

// __test_cf_fingerprint_stream(ptr,size,chunkSize=0) -> packed JSON
// {one_shot, streamed}: fingerprintOf vs two-pass windowed Fingerprinter
// fed in chunkSize slices (0 = 3 bytes, deliberately unaligned). The two
// must agree for any input — that is the property the windowed adoption
// read relies on for files past one host read.
export function __test_cf_fingerprint_stream(ptr: u32, size: u32): u64 {
  const bytes = viewBytes(ptr, size);
  const oneShot = fingerprintOf(bytes);
  const chunkSize: i32 = 3;
  // Pass 1: filtered length, window by window.
  let filtered: u32 = 0;
  for (let off = 0; off < bytes.length; off += chunkSize) {
    const end = off + chunkSize < bytes.length ? off + chunkSize : bytes.length;
    filtered += countFiltered(bytes.subarray(off, end));
  }
  // Pass 2: hash with the seed known.
  const hasher = new Fingerprinter(filtered);
  for (let off = 0; off < bytes.length; off += chunkSize) {
    const end = off + chunkSize < bytes.length ? off + chunkSize : bytes.length;
    hasher.update(bytes.subarray(off, end));
  }
  const w = new JsonWriter();
  w.beginObj();
  w.key("one_shot"); w.uint(<u64>oneShot);
  w.key("streamed"); w.uint(<u64>hasher.finish());
  w.endObj();
  return packOwned(w.toBytes());
}
