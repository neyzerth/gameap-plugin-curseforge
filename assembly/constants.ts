import { PLUGIN_VERSION } from "./generated/version";

// Round-trip-stable through the panel's CompactPluginID/ParsePluginID base32
// normalization ("curseforge" is already base32 and decodes to <= 8 bytes), so
// /api/plugins/curseforge/... routes resolve literally.
export const PLUGIN_ID: string = "curseforge";
export const PLUGIN_NAME: string = "CurseForge";
export const PLUGIN_AUTHOR: string = "neyzerth (fork of gameap/plugin-minecraft-modrinth)";
export const PLUGIN_DESCRIPTION: string =
  "Browse, install, update and manage game mods from CurseForge (Minecraft, Hytale)";
export const API_VERSION: string = "1";

export const ABILITY_MANAGE: string = "manage";

export const USER_AGENT: string =
  "neyzerth/gameap-plugin-curseforge/" + PLUGIN_VERSION + " (github.com/neyzerth/gameap-plugin-curseforge)";

export { PLUGIN_VERSION };
