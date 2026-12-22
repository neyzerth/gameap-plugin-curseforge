// Minecraft loader -> CurseForge mapping. Single source of truth for which
// classId (6 mods / 5 server plugins), modLoaderType enum and install folder a
// GameAP `mod` server variable means on CurseForge. The class and folder are
// always chosen here, never taken from the client.
//
// Enum (verified in PrismLauncher FlameAPI + fixtures):
//   0 Any, 1 Forge, 2 Cauldron, 3 LiteLoader, 4 Fabric, 5 Quilt, 6 NeoForge.
// CurseForge file.gameVersions carries loader display names ("NeoForge",
// "Fabric", …) plus the numeric version ("1.21.1") and sides ("Client"/"Server").

import { CfFile } from "./types";

export class CfLoaderSpec {
  loader: string; // panel `mod` var value, lowercased
  supported: bool;
  classId: i32; // 6 mods | 5 server plugins | 0 unsupported
  modLoaderType: i32; // 0 any, 1 forge, 2 cauldron, 4 fabric, 5 quilt, 6 neoforge
  loaderNames: string[]; // names CF puts in file.gameVersions, e.g. ["NeoForge"]
  folder: string; // "mods" | "plugins"

  constructor(
    loader: string,
    supported: bool,
    classId: i32,
    modLoaderType: i32,
    loaderNames: string[],
    folder: string
  ) {
    this.loader = loader;
    this.supported = supported;
    this.classId = classId;
    this.modLoaderType = modLoaderType;
    this.loaderNames = loaderNames;
    this.folder = folder;
  }
}

function names(arr: string[]): string[] {
  return arr;
}

// Resolve a loader name (case-insensitive) for the given game. Returns null
// for unknown loaders; returns a `supported = false` spec for vanilla so
// callers can show a notice. Games without a loader concept (Hytale) ignore
// the raw value and resolve to the implicit spec.
export function resolveCfLoaderForGame(gameCode: string, raw: string): CfLoaderSpec | null {
  if (gameCode.toLowerCase() == "hytale") {
    return new CfLoaderSpec("hytale", true, 9137, 0, names([]), "mods");
  }
  return resolveCfLoader(raw);
}

export function resolveCfLoader(raw: string): CfLoaderSpec | null {
  const l = raw.toLowerCase();

  if (l == "fabric") {
    return new CfLoaderSpec("fabric", true, 6, 4, names(["Fabric"]), "mods");
  }
  if (l == "quilt") {
    return new CfLoaderSpec("quilt", true, 6, 5, names(["Quilt", "Fabric"]), "mods");
  }
  if (l == "forge") {
    return new CfLoaderSpec("forge", true, 6, 1, names(["Forge"]), "mods");
  }
  if (l == "neoforge") {
    return new CfLoaderSpec("neoforge", true, 6, 6, names(["NeoForge"]), "mods");
  }
  if (l == "cauldron") {
    return new CfLoaderSpec("cauldron", true, 6, 2, names(["Cauldron", "Forge"]), "mods");
  }
  if (l == "paper") {
    return new CfLoaderSpec("paper", true, 5, 0, names([]), "plugins");
  }
  if (l == "purpur") {
    return new CfLoaderSpec("purpur", true, 5, 0, names([]), "plugins");
  }
  if (l == "spigot") {
    return new CfLoaderSpec("spigot", true, 5, 0, names([]), "plugins");
  }
  if (l == "craftbukkit") {
    return new CfLoaderSpec("craftbukkit", true, 5, 0, names([]), "plugins");
  }
  if (l == "folia") {
    return new CfLoaderSpec("folia", true, 5, 0, names([]), "plugins");
  }
  if (l == "bungeecord") {
    return new CfLoaderSpec("bungeecord", true, 5, 0, names([]), "plugins");
  }
  if (l == "velocity") {
    return new CfLoaderSpec("velocity", true, 5, 0, names([]), "plugins");
  }
  if (l == "waterfall") {
    return new CfLoaderSpec("waterfall", true, 5, 0, names([]), "plugins");
  }
  if (l == "vanilla" || l == "") {
    return new CfLoaderSpec("vanilla", false, 0, 0, names([]), "mods");
  }

  return null;
}

// True when a CurseForge file's gameVersions prove it targets this loader.
// Server-plugin specs (modLoaderType 0) carry no loader names and match any
// file of the class (the classId already filtered them).
export function fileMatchesLoader(spec: CfLoaderSpec, gameVersions: string[]): bool {
  if (!spec.supported) {
    return false;
  }
  if (spec.loaderNames.length == 0) {
    return true;
  }
  for (let i = 0; i < gameVersions.length; i++) {
    const gv = gameVersions[i];
    for (let j = 0; j < spec.loaderNames.length; j++) {
      if (gv == spec.loaderNames[j]) {
        return true;
      }
    }
  }
  return false;
}

export function fileMatchesLoaderFile(spec: CfLoaderSpec, file: CfFile): bool {
  return fileMatchesLoader(spec, file.gameVersions);
}

// Display names of the loaders a file declares (gameVersions minus plain
// versions and sides), used by the versions modal in the frontend contract.
export function fileLoaderNames(file: CfFile): string[] {
  const out = new Array<string>();
  for (let i = 0; i < file.gameVersions.length; i++) {
    const gv = file.gameVersions[i];
    if (gv == "Client" || gv == "Server") {
      continue;
    }
    if (isVersionLike(gv)) {
      continue;
    }
    out.push(gv);
  }
  return out;
}

function isVersionLike(s: string): bool {
  // "1.21.1", "1.20", "26.1" … start with a digit; "Early Access" does not.
  if (s.length == 0) {
    return false;
  }
  const c = s.charCodeAt(0);
  return c >= 0x30 && c <= 0x39;
}

// Relation type names, shared with deps resolution (Fase 3).
export function relationTypeName(t: i32): string {
  if (t == 1) return "include";
  if (t == 2) return "optional";
  if (t == 3) return "required";
  if (t == 4) return "tool";
  if (t == 5) return "incompatible";
  if (t == 6) return "embedded";
  return "unknown";
}
