// Small pure predicates over CurseForge files, shared by the catalogue,
// dependency resolution and the mutation handlers. Kept in core/ so nothing
// in core/ has to import from handlers/.

import { CfFile } from "../curseforge/types";

// Does this file target the requested game version? The game version is
// only a filter when the request carries one (Hytale sends none, and its
// files label themselves "Early Access").
export function fileMatchesVersion(file: CfFile, gameVersion: string): bool {
  if (gameVersion.length == 0) {
    return true;
  }
  for (let i = 0; i < file.gameVersions.length; i++) {
    if (file.gameVersions[i] == gameVersion) {
      return true;
    }
  }
  return false;
}
