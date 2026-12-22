// Shapes exchanged with the plugin backend. The backend maps CurseForge
// responses onto these shapes, so the frontend never sees the wire format
// of either catalogue.

export interface ServerTabProps {
  serverId: number;
  server: PanelServer;
  pluginId: string;
}

// The runtime server object carries more than the SDK's ServerData type exposes;
// vars and game are present but untyped there.
export interface PanelServer {
  id: number;
  name?: string;
  process_active?: boolean;
  vars?: Record<string, string>;
  game?: { code?: string; engine?: string; name?: string };
}

export interface LoaderInfo {
  value: string;
  supported: boolean;
  project_type: string;
  folder: string;
  /** Loader names as CurseForge spells them in file gameVersions (e.g. "NeoForge"). */
  cf_loaders: string[];
  cf_game_id?: number;
  cf_class_id?: number;
  mod_loader_type?: number;
}

export interface StateResponse {
  server_id: number;
  node_id: number;
  game: { code: string; engine: string };
  plugin_version: string;
  installed_count: number;
  api_key_configured?: boolean;
  // Hytale only: the version read from the server's version.txt.
  game_version?: string;
  loader: LoaderInfo | null;
  folder_exists?: boolean;
}

export interface SettingsResponse {
  api_key_set: boolean;
  api_key_hint: string;
  secrets_grant: boolean;
}

export interface VerifyResponse {
  ok: boolean;
  status: "ok" | "invalid_key" | "upstream_error" | "unreachable";
}

export interface CatalogHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  icon_url: string;
  date_modified: string;
  project_type: string;
  categories?: string[];
  website_url?: string;
}

export interface SearchResponse {
  hits: CatalogHit[];
  total_hits: number;
  offset: number;
  limit: number;
}

export interface CatalogCategory {
  /** Numeric CurseForge category id (stringified). Sent back as `category_id`. */
  id?: string;
  icon: string;
  name: string;
  project_type: string;
  header: string;
}

export interface CatalogGalleryImage {
  url: string;
  featured?: boolean;
  title?: string;
  description?: string;
  ordering?: number;
}

export interface CatalogLicense {
  id: string;
  name?: string;
  url?: string | null;
}

// Full project object the details modal renders. CurseForge has no
// followers/license, so those stay 0/null and the modal hides them.
export interface CatalogProject {
  id: string;
  slug: string;
  title: string;
  description: string;
  /** Long description (plain text; any HTML stripped server-side). */
  body?: string;
  icon_url?: string | null;
  project_type: string;
  categories?: string[];
  downloads: number;
  followers: number;
  license?: CatalogLicense | null;
  gallery?: CatalogGalleryImage[];
  source_url?: string | null;
  issues_url?: string | null;
  wiki_url?: string | null;
  discord_url?: string | null;
  website_url?: string | null;
  published?: string;
  updated?: string;
}

export interface CatalogDependency {
  project_id: string | null;
  version_id: string | null;
  file_name: string | null;
  dependency_type: string;
}

export interface CatalogVersion {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  version_type: string;
  game_versions: string[];
  loaders: string[];
  downloads: number;
  date_published: string;
  changelog?: string;
  featured?: boolean;
  dependencies: CatalogDependency[];
  files: Array<{ url: string; filename: string; primary: boolean; size: number }>;
}

export interface InstalledMod {
  project_id: string;
  project_type: string;
  slug: string;
  name: string;
  icon_url: string;
  version_id: string;
  version_number: string;
  filename: string;
  loader: string;
  game_version: string;
  size: number;
  enabled: boolean;
  missing: boolean;
  installed_as_dependency: boolean;
  updated_at: number;
}

export interface InstalledResponse {
  folder: string;
  folder_exists: boolean;
  mods: InstalledMod[];
  unmanaged: Array<{ filename: string; enabled: boolean }>;
}

export interface PreviewDependency {
  project_id: string;
  version_id: string;
  version_number: string;
  name: string;
  icon_url: string;
  filename: string;
  size: number;
  depth: number;
  required_by: string;
  already_installed: boolean;
}

export interface PreviewResponse {
  root: {
    project_id: string;
    version_id: string;
    version_number: string;
    name: string;
    filename: string;
    size: number;
    already_installed: boolean;
  };
  dependencies: PreviewDependency[];
  total_download_size: number;
  warnings: Array<{ code: string; project_id: string; message: string }>;
}
