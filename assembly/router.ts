// Route table and dispatch. The matcher mirrors the host's matchPath (segment-wise
// comparison, {name} captures, first match wins), so the table is the single source
// of truth for the plugin's HTTP surface.

import { HTTPRequest } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRequest";
import { HTTPResponse } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPResponse";
import { HTTPRoute } from "@gameap/proto-as/assembly/proto/gameap/plugin/HTTPRoute";
import { ApiError, ErrBox, errorResponse } from "./http/response";

import { handleState } from "./handlers/state";
import {
  handleSearch,
  handleProjects,
  handleVersions,
  handleTagGameVersions,
  handleTagLoaders,
  handleTagCategories,
  handleIcon,
} from "./handlers/proxy";
import { handleInstalled } from "./handlers/installed";
import { handlePreviewInstall } from "./handlers/preview";
import { handleInstall } from "./handlers/install";
import { handleUpdate } from "./handlers/update";
import { handleToggle } from "./handlers/toggle";
import { handleUninstall } from "./handlers/uninstall";
import {
  handleGetSettings,
  handlePutSettings,
  handleDeleteSettings,
  handleVerifySettings,
} from "./handlers/settings";
import { handlePluginIcon } from "./handlers/pluginicon";

export const enum RouteId {
  State,
  Search,
  Projects,
  Icon,
  PluginIcon,
  Versions,
  TagGameVersions,
  TagLoaders,
  TagCategories,
  Installed,
  PreviewInstall,
  Install,
  Update,
  Toggle,
  Uninstall,
  SettingsGet,
  SettingsPut,
  SettingsDelete,
  SettingsVerify,
}

class RouteDef {
  id: RouteId;
  method: string;
  pattern: string;
  description: string;
  requiresAuth: bool;
  adminOnly: bool;

  constructor(
    id: RouteId,
    method: string,
    pattern: string,
    description: string,
    requiresAuth: bool = true,
    adminOnly: bool = true
  ) {
    this.id = id;
    this.method = method;
    this.pattern = pattern;
    this.description = description;
    this.requiresAuth = requiresAuth;
    this.adminOnly = adminOnly;
  }
}

// Literal-segment routes precede parameterised ones with the same shape. All routes
// require an admin session except the icon proxy, which serves public ForgeCDN
// images: an <img> tag cannot send the Authorization header, so it must be reachable
// unauthenticated (its URL is validated to forgecdn.net, so it is not an open proxy).
const ROUTES: RouteDef[] = [
  new RouteDef(RouteId.State, "GET", "/servers/{id}/state", "Loader detection and installed summary"),
  new RouteDef(RouteId.Search, "GET", "/servers/{id}/catalog/search", "Search the CurseForge catalogue"),
  new RouteDef(RouteId.Projects, "GET", "/servers/{id}/catalog/projects", "Bulk project lookup by ids"),
  new RouteDef(RouteId.Icon, "GET", "/servers/{id}/catalog/icon", "Proxy and cache a ForgeCDN icon image", false, false),
  new RouteDef(RouteId.PluginIcon, "GET", "/plugin-icon", "CurseForge plugin icon (SVG)"),
  new RouteDef(RouteId.TagGameVersions, "GET", "/servers/{id}/catalog/tags/game-versions", "Minecraft versions"),
  new RouteDef(RouteId.TagLoaders, "GET", "/servers/{id}/catalog/tags/loaders", "Game loaders"),
  new RouteDef(RouteId.TagCategories, "GET", "/servers/{id}/catalog/tags/categories", "CurseForge categories"),
  new RouteDef(RouteId.Versions, "GET", "/servers/{id}/catalog/projects/{project}/versions", "Compatible versions of a project"),
  new RouteDef(RouteId.Installed, "GET", "/servers/{id}/mods", "Installed mods reconciled with disk"),
  new RouteDef(RouteId.PreviewInstall, "POST", "/servers/{id}/mods/preview-install", "Resolve dependencies before install"),
  new RouteDef(RouteId.Install, "POST", "/servers/{id}/mods/install", "Install a mod and optional dependencies"),
  new RouteDef(RouteId.Update, "POST", "/servers/{id}/mods/update", "Update a mod to a newer version"),
  new RouteDef(RouteId.Toggle, "POST", "/servers/{id}/mods/{project}/toggle", "Enable or disable a mod"),
  new RouteDef(RouteId.Uninstall, "DELETE", "/servers/{id}/mods/{project}", "Uninstall a mod"),
  // Plugin-wide admin settings (not per-server): the encrypted API key.
  new RouteDef(RouteId.SettingsGet, "GET", "/settings", "CurseForge API key status"),
  new RouteDef(RouteId.SettingsPut, "PUT", "/settings", "Store the CurseForge API key (encrypted)"),
  new RouteDef(RouteId.SettingsDelete, "DELETE", "/settings", "Remove the CurseForge API key"),
  new RouteDef(RouteId.SettingsVerify, "POST", "/settings/verify", "Probe the CurseForge API with the stored key"),
];

export function httpRoutes(): HTTPRoute[] {
  const out = new Array<HTTPRoute>(ROUTES.length);
  for (let i = 0; i < ROUTES.length; i++) {
    const r = ROUTES[i];
    out[i] = new HTTPRoute(r.pattern, [r.method], r.requiresAuth, r.adminOnly, r.description);
  }
  return out;
}

class MatchResult {
  id: i32;
  params: Map<string, string>;

  constructor(id: i32, params: Map<string, string>) {
    this.id = id;
    this.params = params;
  }
}

function splitSegments(path: string): string[] {
  let s = path;
  while (s.length > 0 && s.charCodeAt(0) == 0x2f) {
    s = s.substr(1);
  }
  while (s.length > 0 && s.charCodeAt(s.length - 1) == 0x2f) {
    s = s.substr(0, s.length - 1);
  }
  if (s.length == 0) {
    return [];
  }
  return s.split("/");
}

function matchPattern(pattern: string, segs: string[]): Map<string, string> | null {
  const pat = splitSegments(pattern);
  if (pat.length != segs.length) {
    return null;
  }
  const params = new Map<string, string>();
  for (let i = 0; i < pat.length; i++) {
    const p = pat[i];
    if (p.length >= 2 && p.charCodeAt(0) == 0x7b && p.charCodeAt(p.length - 1) == 0x7d) {
      params.set(p.substr(1, p.length - 2), segs[i]);
    } else if (p != segs[i]) {
      return null;
    }
  }
  return params;
}

function matchRoute(method: string, path: string): MatchResult {
  const segs = splitSegments(path);
  const m = method.toUpperCase();
  for (let i = 0; i < ROUTES.length; i++) {
    const r = ROUTES[i];
    if (r.method != m) {
      continue;
    }
    const params = matchPattern(r.pattern, segs);
    if (params !== null) {
      return new MatchResult(r.id, params);
    }
  }
  return new MatchResult(-1, new Map<string, string>());
}

function invoke(id: i32, req: HTTPRequest, params: Map<string, string>): HTTPResponse | null {
  switch (id) {
    case RouteId.State:
      return handleState(req, params);
    case RouteId.Search:
      return handleSearch(req, params);
    case RouteId.Projects:
      return handleProjects(req, params);
    case RouteId.Icon:
      return handleIcon(req, params);
    case RouteId.PluginIcon:
      return handlePluginIcon(req, params);
    case RouteId.Versions:
      return handleVersions(req, params);
    case RouteId.TagGameVersions:
      return handleTagGameVersions(req, params);
    case RouteId.TagLoaders:
      return handleTagLoaders(req, params);
    case RouteId.TagCategories:
      return handleTagCategories(req, params);
    case RouteId.Installed:
      return handleInstalled(req, params);
    case RouteId.PreviewInstall:
      return handlePreviewInstall(req, params);
    case RouteId.Install:
      return handleInstall(req, params);
    case RouteId.Update:
      return handleUpdate(req, params);
    case RouteId.Toggle:
      return handleToggle(req, params);
    case RouteId.Uninstall:
      return handleUninstall(req, params);
    case RouteId.SettingsGet:
      return handleGetSettings(req);
    case RouteId.SettingsPut:
      return handlePutSettings(req);
    case RouteId.SettingsDelete:
      return handleDeleteSettings(req);
    case RouteId.SettingsVerify:
      return handleVerifySettings(req);
    default:
      return null;
  }
}

export function dispatch(req: HTTPRequest): HTTPResponse {
  ErrBox.clear();
  const match = matchRoute(req.method, req.path);
  if (match.id < 0) {
    return errorResponse(new ApiError(404, "NOT_FOUND", "route not found"));
  }
  const resp = invoke(match.id, req, match.params);
  if (resp !== null) {
    return resp;
  }
  const err = ErrBox.take();
  if (err !== null) {
    return errorResponse(err);
  }
  return errorResponse(new ApiError(500, "INTERNAL_ERROR", "handler produced no response"));
}
