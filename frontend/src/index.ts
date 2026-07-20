import type { PluginDefinition } from "@gameap/plugin-sdk";

import ModrinthTab from "./components/ModrinthTab.vue";
import { translations } from "./translations";

export const minecraftModrinthPlugin: PluginDefinition = {
  id: "dshdabjp2l73a",
  name: "Minecraft Modrinth",
  version: "0.1.0",
  apiVersion: "1.0",
  description: "Browse, install, update and manage Minecraft mods and plugins from Modrinth",
  author: "GameAP",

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
          permissions: ["plugin:dshdabjp2l73a:manage"],
        },
        checkGame: {
          engines: ["Minecraft"],
        },
      },
    ],
  },
};
