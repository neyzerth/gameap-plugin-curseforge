import type { PluginDefinition } from "@gameap/plugin-sdk";

import CatalogTab from "./components/CatalogTab.vue";
import SettingsPage from "./components/SettingsPage.vue";
import { translations } from "./translations";
import curseforgeIconSvg from "./assets/curseforge-icon.svg?raw";

// The panel renders tab/menu icons by name through GIcon (registry lookup,
// unknown → fa-circle-question). The CurseForge mark is registered under
// "curseforge" in onInit below; this plugin ships no icon field of its own
// (PluginInfo has none), so tab and menu both point at this name instead.
const CURSEFORGE_ICON = "curseforge";
const CURSEFORGE_ICON_PATH =
  "M332 251H153s25-32 91-54c0 0-89-11-159 54l15-55s60-33 61-74-84-45-96-45H34V38L0 0h271v30h124s0 27-93 50c0 0-48 12-49 43-7 31 62 75 62 75";
void curseforgeIconSvg;

// The plugin build only externalizes vue/naive-ui to window globals; the
// SDK is *bundled*, so its registerIcons would write into a private copy of
// the icon registry the panel never reads. The panel itself exposes the
// real @gameap/ui module as window.gameapUI (loader.js) — register there.
// Registered icon must be the raw SVG-data shape GIcon understands
// (`{ __svgIcon, viewBox, paths, aspect }`); defineSvgIcon is not
// re-exported by the plugin SDK, so the object is built literally.
function registerCurseforgeIcon(): void {
  const gameapUI = (window as unknown as {
    gameapUI?: { registerIcons?: (icons: Record<string, unknown>) => void };
  }).gameapUI;
  gameapUI?.registerIcons?.({
    [CURSEFORGE_ICON]: {
      __svgIcon: true,
      // GIcon fixes the SVG height (1.25em ≈ 17.5px) and scales width by
      // aspect, while the neighbouring Font Awesome <i> glyphs are only
      // ~14PX tall. A tight viewBox therefore renders the mark at full
      // 17.5px height. This padded viewBox (-31.5 -31.5 458 314) makes the
      // glyph itself ~22.0x14.0px — same optical height as the <i> icons,
      // width keeps the artwork's own 395:251 ratio.
      viewBox: "-31.5 -31.5 458 314",
      paths: [CURSEFORGE_ICON_PATH],
      aspect: 458 / 314,
    },
  });
}

export const curseForgePlugin: PluginDefinition = {
  id: "curseforge",
  name: "CurseForge",
  version: "0.5.13",
  apiVersion: "1.0",
  description: "Browse, install, update and manage game mods from CurseForge (Minecraft, Hytale)",
  author: "neyzerth",

  translations,

  // Register the CurseForge mark as SVG-data so GIcon renders it (fill
  // currentColor) wherever the tab/menu name it.
  onInit: () => {
    registerCurseforgeIcon();
  },

  routes: [
    {
      path: "/settings",
      name: "settings",
      component: SettingsPage,
      meta: { requiresAuth: true, requiresAdmin: true },
    },
  ],

  menuItems: [
    {
      section: "admin",
      icon: CURSEFORGE_ICON,
      text: "@:settings_title",
      // normalizeRoute in the panel loader prefixes `plugin.<pluginId>.` to
      // every named route, so the bare route name ("settings") resolves to
      // plugin.curseforge.settings. A fully-qualified name would double-prefix
      // and never match any registered route.
      route: { name: "settings" },
      order: 200,
      adminOnly: true,
    },
  ],

  slots: {
    "server-tabs": [
      {
        component: CatalogTab,
        order: 100,
        label: "@:tab_label",
        icon: CURSEFORGE_ICON,
        name: "curseforge",
        checkPermission: {
          type: "hasServerPermissions",
          permissions: ["plugin:curseforge:manage"],
        },
        checkGame: {
          codes: ["minecraft", "hytale"],
        },
      },
    ],
  },
};
