// Parsed Modrinth entities. Only fields the backend acts on are modelled; the
// frontend receives full catalogue responses via byte pass-through.

export class ModrinthFile {
  url: string = "";
  filename: string = "";
  primary: bool = false;
  size: u64 = 0;
  sha1: string = "";
}

export class ModrinthDependency {
  versionId: string = "";
  projectId: string = "";
  fileName: string = "";
  dependencyType: string = ""; // required | optional | incompatible | embedded
}

export class ModrinthVersion {
  id: string = "";
  projectId: string = "";
  name: string = "";
  versionNumber: string = "";
  versionType: string = ""; // release | beta | alpha
  gameVersions: string[] = [];
  loaders: string[] = [];
  dependencies: ModrinthDependency[] = [];
  files: ModrinthFile[] = [];

  // The file marked primary, else the first .jar, else null.
  pickPrimaryFile(): ModrinthFile | null {
    let firstJar: ModrinthFile | null = null;
    for (let i = 0; i < this.files.length; i++) {
      const f = this.files[i];
      if (f.primary) {
        return f;
      }
      if (firstJar === null && f.filename.toLowerCase().endsWith(".jar")) {
        firstJar = f;
      }
    }
    if (firstJar !== null) {
      return firstJar;
    }
    return this.files.length > 0 ? this.files[0] : null;
  }
}

export class ProjectSummary {
  id: string = "";
  slug: string = "";
  title: string = "";
  iconUrl: string = "";
  projectType: string = "";
}
