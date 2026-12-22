import type { PluginDefinition } from "@gameap/plugin-sdk";

import ModrinthTab from "./components/ModrinthTab.vue";
import SettingsPage from "./components/SettingsPage.vue";
import { translations } from "./translations";

export const curseForgePlugin: PluginDefinition = {
  id: "curseforge",
  name: "CurseForge",
  version: "0.1.0",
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
      // The panel registers plugin routes as `plugin.<pluginId>.<route.name>`
      // (store/plugins: name: `plugin.${pluginId}.${route.name}`), so the menu
      // item must point at the fully-qualified route name.
      route: { name: "plugin.curseforge.settings" },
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
        name: "modrinth",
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
