// HTTP client for the plugin backend. Uses the panel's axios instance (window.axios,
// externalized by the build) so auth and base URL handling come for free. Every route
// lives under /api/plugins/{pluginId}.

import axios from "axios";
import type {
  StateResponse,
  SearchResponse,
  CatalogCategory,
  CatalogVersion,
  CatalogProject,
  InstalledResponse,
  PreviewResponse,
  SettingsResponse,
  VerifyResponse,
} from "../types";

function base(pluginId: string): string {
  return `/api/plugins/${pluginId}`;
}

export interface ServerDetails {
  aliases: Record<string, unknown> | null;
  vars: Record<string, string> | null;
  game: { code?: string; engine?: string } | null;
}

// Fetch fresh server data from the panel so the loader/version reflect the current
// settings even when the tab's server prop is stale. `aliases` is the merged map
// (game-mod defaults + server var overrides) where `mod` and `version` live.
export async function getServerDetails(serverId: number): Promise<ServerDetails> {
  const res = await axios.get(`/api/servers/${serverId}`);
  const d = res.data as { aliases?: Record<string, unknown>; vars?: Record<string, string>; game?: { code?: string; engine?: string } };
  return { aliases: d.aliases || null, vars: d.vars || null, game: d.game || null };
}

export interface SearchParams {
  loader: string;
  q?: string;
  game_version?: string;
  offset?: number;
  limit?: number;
  index?: string;
  /** Numeric CurseForge category ids, as stringified numbers. */
  category_id?: string[];
}

export async function getState(pluginId: string, serverId: number, loader: string, gameVersion: string): Promise<StateResponse> {
  const res = await axios.get(`${base(pluginId)}/servers/${serverId}/state`, {
    params: { loader, game_version: gameVersion },
  });
  return res.data as StateResponse;
}

export async function search(pluginId: string, serverId: number, params: SearchParams): Promise<SearchResponse> {
  const res = await axios.get(`${base(pluginId)}/servers/${serverId}/catalog/search`, {
    params,
    paramsSerializer: { indexes: null },
  });
  return res.data as SearchResponse;
}

export async function getCategories(pluginId: string, serverId: number, loader?: string): Promise<CatalogCategory[]> {
  const res = await axios.get(`${base(pluginId)}/servers/${serverId}/catalog/tags/categories`, {
    params: loader ? { loader } : undefined,
  });
  return res.data as CatalogCategory[];
}

export async function getVersions(pluginId: string, serverId: number, project: string, loader: string, gameVersion: string): Promise<CatalogVersion[]> {
  const res = await axios.get(`${base(pluginId)}/servers/${serverId}/catalog/projects/${project}/versions`, {
    params: { loader, game_version: gameVersion },
  });
  return res.data as CatalogVersion[];
}

export async function getProjects(pluginId: string, serverId: number, ids: string[]): Promise<CatalogProject[]> {
  if (ids.length === 0) {
    return [];
  }
  const res = await axios.get(`${base(pluginId)}/servers/${serverId}/catalog/projects`, {
    params: { ids },
    paramsSerializer: { indexes: null },
  });
  return res.data as CatalogProject[];
}

export async function getProject(pluginId: string, serverId: number, id: string): Promise<CatalogProject | null> {
  const projects = await getProjects(pluginId, serverId, [id]);
  return projects.length > 0 ? projects[0] : null;
}

export async function getInstalled(pluginId: string, serverId: number, loader: string): Promise<InstalledResponse> {
  const res = await axios.get(`${base(pluginId)}/servers/${serverId}/mods`, { params: { loader } });
  return res.data as InstalledResponse;
}

export interface InstallBody {
  loader: string;
  game_version: string;
  project_id: string;
  version_id?: string;
  install_dependencies?: boolean;
  dependency_version_ids?: string[];
  force?: boolean;
}

export async function previewInstall(pluginId: string, serverId: number, body: InstallBody): Promise<PreviewResponse> {
  const res = await axios.post(`${base(pluginId)}/servers/${serverId}/mods/preview-install`, body);
  return res.data as PreviewResponse;
}

export async function install(pluginId: string, serverId: number, body: InstallBody): Promise<unknown> {
  const res = await axios.post(`${base(pluginId)}/servers/${serverId}/mods/install`, body);
  return res.data;
}

export async function update(pluginId: string, serverId: number, body: InstallBody): Promise<unknown> {
  const res = await axios.post(`${base(pluginId)}/servers/${serverId}/mods/update`, body);
  return res.data;
}

export async function toggle(pluginId: string, serverId: number, project: string, enabled: boolean): Promise<unknown> {
  const res = await axios.post(`${base(pluginId)}/servers/${serverId}/mods/${project}/toggle`, { enabled });
  return res.data;
}

export async function uninstall(pluginId: string, serverId: number, project: string): Promise<unknown> {
  const res = await axios.delete(`${base(pluginId)}/servers/${serverId}/mods/${project}`);
  return res.data;
}

// Build a same-origin URL that proxies a CurseForge (ForgeCDN) icon through
// the plugin backend (cached, and within the panel's img-src policy).
// Non-ForgecDN or empty urls yield an empty string so the <img> simply
// renders nothing.
export function iconProxyUrl(pluginId: string, serverId: number, url: string | undefined | null): string {
  if (!url || (url.indexOf("https://media.forgecdn.net/") !== 0 && url.indexOf("https://www.forgecdn.net/") !== 0)) {
    return "";
  }
  return `${base(pluginId)}/servers/${serverId}/catalog/icon?url=${encodeURIComponent(url)}`;
}

// ---- plugin-wide settings (admin-only) ----

export async function getSettings(pluginId: string): Promise<SettingsResponse> {
  const res = await axios.get(`${base(pluginId)}/settings`);
  return res.data as SettingsResponse;
}

export async function saveApiKey(pluginId: string, apiKey: string): Promise<SettingsResponse> {
  const res = await axios.put(`${base(pluginId)}/settings`, { api_key: apiKey });
  return res.data as SettingsResponse;
}

export async function deleteApiKey(pluginId: string): Promise<SettingsResponse> {
  const res = await axios.delete(`${base(pluginId)}/settings`);
  return res.data as SettingsResponse;
}

export async function verifyApiKey(pluginId: string): Promise<VerifyResponse> {
  const res = await axios.post(`${base(pluginId)}/settings/verify`);
  return res.data as VerifyResponse;
}

// Extract a human message from an axios error, falling back to `fallback`.
export function apiErrorMessage(error: unknown, fallback: string): string {
  const e = error as { response?: { data?: { message?: string; code?: string } } };
  const data = e && e.response && e.response.data ? e.response.data : null;
  if (data && data.message) {
    return data.message;
  }
  return fallback;
}
