import type {PlannedRelease} from '../planning/index.js';

/** The files being released, with repo-relative `/` separated paths. */
export interface ReleaseFiles {
  /** Unset if there is no such file. */
  readFile(file: string): Promise<string | undefined>;
  writeFile(file: string, content: string): Promise<void>;
}

export interface ReleaseScripts {
  /** Runs a manifest script of the package in `dir`, if it has one; `.` is the repository root. */
  runScript(dir: string, name: string): Promise<void>;
}

export interface ApplyInput {
  releases: PlannedRelease[];
  files: ReleaseFiles;
  scripts: ReleaseScripts;
  /** The changelog section of a release, asked for once its manifest is written. */
  renderEntry(release: PlannedRelease): Promise<string>;
}
