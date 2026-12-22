import type { PluginDefinition } from "@gameap/plugin-sdk";

import ModrinthTab from "./components/ModrinthTab.vue";
import SettingsPage from "./components/SettingsPage.vue";
import { translations } from "./translations";

export const curseForgePlugin: PluginDefinition = {
  id: "curseforge",
  name: "CurseForge",
  version: "0.2.4",
  apiVersion: "1.0",
  description: "Browse, install, update and manage game mods from CurseForge (Minecraft, Hytale)",
  author: "neyzerth",

  translations,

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
      icon: "key",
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
        component: ModrinthTab,
        order: 100,
        label: "@:tab_label",
        icon: "puzzle-piece",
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
