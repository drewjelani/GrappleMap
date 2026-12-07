// Content-addressed names for the app's copies of index.json and details.json (export-data.ts
// writes them, vite.config.ts points the app and its preload at them).

/** A file entry of the export's manifest.json (doc/json-format.md). */
export interface ManifestFile {
  path: string;
  bytes: number;
  sha256: string;
}

/** The parts of manifest.json used here. */
export interface ManifestFiles {
  index: ManifestFile;
  details?: ManifestFile;
}

/** "index.json" with sha256 "ab12cd34…" -> "index.ab12cd34.json". */
export function hashedName(file: Pick<ManifestFile, "path" | "sha256">): string {
  return file.path.replace(/\.json$/, `.${file.sha256.slice(0, 8)}.json`);
}
