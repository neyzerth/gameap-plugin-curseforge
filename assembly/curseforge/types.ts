// Parsed CurseForge entities. Only fields the backend acts on are modelled;
// catalogue list responses are re-serialized by the handlers (Fase 3), so
// these types stay close to the wire shape of api.curseforge.com/v1.

export class CfAuthor {
  id: u64 = 0;
  name: string = "";
  url: string = "";
  avatarUrl: string = "";
}

export class CfCategory {
  id: i32 = 0;
  gameId: i32 = 0;
  name: string = "";
  slug: string = "";
  url: string = "";
  iconUrl: string = "";
  dateModified: string = "";
  isClass: bool = false;
  classId: i32 = 0;
  parentCategoryId: i32 = 0;
  displayIndex: i32 = 0;
}

export class CfScreenshot {
  id: u64 = 0;
  title: string = "";
  description: string = "";
  thumbnailUrl: string = "";
  url: string = "";
}

export class CfDependency {
  modId: string = ""; // CurseForge mod id as string (project ids are strings in our contract)
  relationType: i32 = 0; // 1 include, 2 optional, 3 required, 4 tool, 5 incompatible, 6 embedded
}

export class CfFile {
  id: string = ""; // file id as string
  gameId: i32 = 0;
  modId: string = "";
  isAvailable: bool = false;
  displayName: string = "";
  fileName: string = "";
  releaseType: i32 = 0; // 1 release, 2 beta, 3 alpha
  fileStatus: i32 = 0;
  fileLength: u64 = 0;
  downloadCount: u64 = 0;
  fileDate: string = "";
  downloadUrl: string = ""; // "" when null (e.g. Hytale files) — resolve via download-url endpoint
  gameVersions: string[] = [];
  hashes: string[] = []; // index aligned with `hashAlgos`
  hashAlgos: i32[] = []; // 1 = sha1, 2 = md5
  dependencies: CfDependency[] = [];
  fileFingerprint: u64 = 0;
  isServerPack: bool = false;
  alternateFileId: string = "";

  sha1(): string {
    for (let i = 0; i < this.hashAlgos.length; i++) {
      if (this.hashAlgos[i] == 1) {
        return this.hashes[i];
      }
    }
    return "";
  }
}

export class CfMod {
  id: string = "";
  gameId: i32 = 0;
  name: string = "";
  slug: string = "";
  summary: string = "";
  downloadCount: u64 = 0;
  classId: i32 = 0;
  primaryCategoryId: i32 = 0;
  status: i32 = 0;
  isAvailable: bool = false;
  allowModDistribution: bool = true;
  licenseType: i32 = 0;
  dateCreated: string = "";
  dateModified: string = "";
  dateReleased: string = "";
  websiteUrl: string = "";
  wikiUrl: string = "";
  issuesUrl: string = "";
  sourceUrl: string = "";
  logoUrl: string = "";
  logoThumbnailUrl: string = "";
  authors: CfAuthor[] = [];
  categories: CfCategory[] = [];
  screenshots: CfScreenshot[] = [];
  latestFiles: CfFile[] = [];

  authorName(): string {
    return this.authors.length > 0 ? this.authors[0].name : "";
  }

  categoryNames(): string[] {
    const out = new Array<string>();
    for (let i = 0; i < this.categories.length; i++) {
      out.push(this.categories[i].name);
    }
    return out;
  }
}

export class CfPagination {
  index: i32 = 0;
  pageSize: i32 = 0;
  resultCount: i32 = 0;
  totalCount: i32 = 0;
}

export class CfSearchResult {
  data: CfMod[] = [];
  pagination: CfPagination = new CfPagination();
}

export class CfGame {
  id: i32 = 0;
  name: string = "";
  slug: string = "";
  dateModified: string = "";
  iconUrl: string = "";
  tileUrl: string = "";
  coverUrl: string = "";
  status: i32 = 0;
  apiStatus: i32 = 0;
}
