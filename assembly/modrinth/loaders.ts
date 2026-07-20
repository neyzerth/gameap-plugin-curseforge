// Single source of truth mapping a GameAP `mod` server variable to Modrinth's
// project type, loader facets and the install folder. The folder is always chosen
// here, never taken from the client, so a request cannot steer file placement.

export class LoaderSpec {
  loader: string;
  supported: bool;
  projectType: string; // "mod" | "plugin"
  facetLoaders: string[]; // Modrinth loader categories, OR-combined in a facet group
  folder: string; // "mods" | "plugins"

  constructor(
    loader: string,
    supported: bool,
    projectType: string,
    facetLoaders: string[],
    folder: string
  ) {
    this.loader = loader;
    this.supported = supported;
    this.projectType = projectType;
    this.facetLoaders = facetLoaders;
    this.folder = folder;
  }
}

// Resolve a loader name (case-insensitive). Returns null for unknown loaders;
// returns a `supported = false` spec for vanilla so callers can show a notice.
export function resolveLoader(raw: string): LoaderSpec | null {
  const l = raw.toLowerCase();

  if (l == "fabric") {
    return new LoaderSpec("fabric", true, "mod", ["fabric"], "mods");
  }
  if (l == "quilt") {
    return new LoaderSpec("quilt", true, "mod", ["quilt", "fabric"], "mods");
  }
  if (l == "forge") {
    return new LoaderSpec("forge", true, "mod", ["forge"], "mods");
  }
  if (l == "neoforge") {
    return new LoaderSpec("neoforge", true, "mod", ["neoforge"], "mods");
  }
  if (l == "cauldron") {
    return new LoaderSpec("cauldron", true, "mod", ["forge"], "mods");
  }
  if (l == "paper") {
    return new LoaderSpec("paper", true, "plugin", ["paper", "spigot", "bukkit"], "plugins");
  }
  if (l == "purpur") {
    return new LoaderSpec("purpur", true, "plugin", ["purpur", "paper", "spigot", "bukkit"], "plugins");
  }
  if (l == "spigot") {
    return new LoaderSpec("spigot", true, "plugin", ["spigot", "bukkit"], "plugins");
  }
  if (l == "craftbukkit") {
    return new LoaderSpec("craftbukkit", true, "plugin", ["bukkit"], "plugins");
  }
  if (l == "folia") {
    return new LoaderSpec("folia", true, "plugin", ["folia", "paper", "bukkit"], "plugins");
  }
  if (l == "bungeecord") {
    return new LoaderSpec("bungeecord", true, "plugin", ["bungeecord"], "plugins");
  }
  if (l == "velocity") {
    return new LoaderSpec("velocity", true, "plugin", ["velocity"], "plugins");
  }
  if (l == "waterfall") {
    return new LoaderSpec("waterfall", true, "plugin", ["waterfall", "bungeecord"], "plugins");
  }
  if (l == "vanilla" || l == "") {
    return new LoaderSpec("vanilla", false, "mod", [], "mods");
  }

  return null;
}

// True if any of the version's declared loaders is compatible with this spec.
export function loadersOverlap(spec: LoaderSpec, versionLoaders: string[]): bool {
  for (let i = 0; i < versionLoaders.length; i++) {
    const vl = versionLoaders[i].toLowerCase();
    for (let j = 0; j < spec.facetLoaders.length; j++) {
      if (vl == spec.facetLoaders[j]) {
        return true;
      }
    }
  }
  return false;
}
