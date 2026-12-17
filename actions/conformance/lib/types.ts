export const CHECK_IDS = [
  'pinned-uses',
  'dependabot',
  'lockfiles',
  'version-files',
  'license',
  'required-files',
  'readme-style',
  'symlinks',
  'tsconfig',
  'oxc-presets',
  'typescript-packages',
  'rustfmt',
  'clippy',
  'workspace-lints',
  'cargo-deny',
  'exceptions',
] as const;

export type CheckId = (typeof CHECK_IDS)[number];
export type Languages = 'rust' | 'typescript' | 'both' | 'none';
export type ReleaseKind =
  'none' | 'npm' | 'pypi' | 'crates' | 'binary' | 'container' | 'application';
export type LicensePolicy =
  'rust-dual' | 'ts-mit' | 'agpl-exception' | 'private-unreleased';
export type RepositoryVisibility = 'public' | 'private';
export type Strictness = 'report' | 'enforce';

export interface ConformanceOptions {
  root: string;
  languages: Languages;
  releaseKinds: ReleaseKind[];
  licensePolicy: LicensePolicy;
  strictness: Strictness;
  exceptions?: string;
  repositoryName?: string;
  repositoryVisibility?: RepositoryVisibility;
  out?: string;
  today?: string;
}

export interface Finding {
  check: CheckId;
  path: string;
  message: string;
}

export interface ExceptedFinding extends Finding {
  reason: string;
  expires: string;
}

export type CheckStatus = 'pass' | 'findings' | 'skipped';

export interface CheckResult {
  check: CheckId;
  status: CheckStatus;
  findings: Finding[];
  excepted: ExceptedFinding[];
}

export interface Versions {
  toolchains: {
    bun: string;
    node: string;
    python: string;
    uv: string;
    rust: string;
    'rust-nightly': string;
  };
  packages: {
    typescript: string;
    '@qntx/tsconfig': string;
    '@qntx/oxlint': string;
    '@qntx/oxfmt': string;
  };
}

export interface Repository {
  root: string;
  tracked: Set<string>;
  files: Set<string>;
  symlinks: Set<string>;
  isGit: boolean;
  read(path: string): string | null;
  readBuffer(path: string): Buffer | null;
  trackedFiles(): string[];
  hasTracked(path: string): boolean;
  isSymlink(path: string): boolean;
  isExternalSymlink(path: string): boolean;
}

export interface CheckContext {
  repo: Repository;
  versions: Versions;
  templates: {
    rustfmt: unknown;
    clippy: unknown;
    deny: unknown;
    lints: unknown;
  };
  licensePolicy: LicensePolicy;
  repositoryName?: string;
  repositoryVisibility?: RepositoryVisibility;
}

export interface AppliedException {
  entry: number;
  check: CheckId;
  path: string;
  reason: string;
  expires: string;
  matched: number;
}

export interface ConformanceResult {
  options: ConformanceOptions;
  versions: Versions;
  results: CheckResult[];
  findings: Finding[];
  excepted: ExceptedFinding[];
  appliedExceptions: AppliedException[];
  markdown: string;
  json: string;
  annotations: string[];
  exitCode: number;
  notGit: boolean;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function compareFindings(a: Finding, b: Finding): number {
  return (
    a.check.localeCompare(b.check) ||
    a.path.localeCompare(b.path) ||
    a.message.localeCompare(b.message)
  );
}
