import type { PluginDefinition } from "@gameap/plugin-sdk";

import ModrinthTab from "./components/ModrinthTab.vue";
import { translations } from "./translations";

export const curseForgePlugin: PluginDefinition = {
  id: "curseforge",
  name: "CurseForge",
  version: "0.1.0",
  apiVersion: "1.0",
  description: "Browse, install, update and manage game mods from CurseForge (Minecraft, Hytale)",
  author: "neyzerth",

  translations,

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
