import { PLUGIN_VERSION } from "./generated/version";

// Round-trip-stable through the panel's CompactPluginID/ParsePluginID base32
// normalization, so /api/plugins/dshdabjp2l73a/... routes resolve literally.
export const PLUGIN_ID: string = "dshdabjp2l73a";
export const PLUGIN_NAME: string = "Minecraft Modrinth";
export const PLUGIN_AUTHOR: string = "GameAP";
export const PLUGIN_DESCRIPTION: string =
  "Browse, install, update and manage Minecraft mods and plugins from Modrinth";
export const API_VERSION: string = "1";

export const ABILITY_MANAGE: string = "manage";

export const USER_AGENT: string =
  "gameap/plugin-minecraft-modrinth/" + PLUGIN_VERSION + " (github.com/gameap)";

export { PLUGIN_VERSION };
