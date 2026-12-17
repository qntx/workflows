import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runConformance } from './lib/run';
import { resolveRoot } from './lib/repo';
import { validDate } from './lib/exceptions';
import type {
  Languages,
  LicensePolicy,
  ReleaseKind,
  RepositoryVisibility,
  Strictness,
} from './lib/types';

export { runConformance } from './lib/run';

const LANGUAGES = new Set(['rust', 'typescript', 'both', 'none']);
const RELEASE_KINDS = new Set([
  'none',
  'npm',
  'pypi',
  'crates',
  'binary',
  'container',
  'application',
]);
const LICENSE_POLICIES = new Set([
  'rust-dual',
  'ts-mit',
  'agpl-exception',
  'private-unreleased',
]);
const STRICTNESS = new Set(['report', 'enforce']);
const REPOSITORY_VISIBILITIES = new Set(['public', 'private']);

function usageError(message: string): never {
  console.error(`::error::${message}`);
  process.exit(2);
}

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';
    if (!arg.startsWith('--')) {
      usageError(`unexpected positional argument ${arg}`);
    }
    const key = arg.slice(2);
    if (
      ![
        'root',
        'languages',
        'release-kinds',
        'license-policy',
        'strictness',
        'exceptions',
        'repository-name',
        'repository-visibility',
        'out',
        'today',
      ].includes(key)
    ) {
      usageError(`unknown option --${key}`);
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      usageError(`missing value for --${key}`);
    }
    out[key] = value;
    index += 1;
  }
  return out;
}

function requireEnum<T extends string>(
  values: Set<string>,
  option: string,
  value: string | undefined,
): T {
  if (value === undefined || !values.has(value)) {
    usageError(
      `invalid or missing --${option} value${value === undefined ? '' : ` ${value}`}`,
    );
  }
  return value as T;
}

function parseReleaseKinds(value: string | undefined): ReleaseKind[] {
  if (value === undefined) {
    usageError('invalid or missing --release-kinds value');
  }
  const entries = value.split(',');
  if (entries.some((entry) => entry === '')) {
    usageError(
      `invalid --release-kinds value ${value}: empty entries are not allowed`,
    );
  }
  const kinds: ReleaseKind[] = [];
  for (const entry of entries) {
    if (!RELEASE_KINDS.has(entry)) {
      usageError(`invalid --release-kinds entry ${entry}`);
    }
    const kind = entry as ReleaseKind;
    if (kinds.includes(kind)) {
      usageError(`duplicate --release-kinds entry ${entry}`);
    }
    kinds.push(kind);
  }
  if (kinds.length > 1 && kinds.includes('none')) {
    usageError(
      `invalid --release-kinds value ${value}: none cannot be combined with other kinds`,
    );
  }
  return kinds;
}

export function main(argv: string[] = process.argv.slice(2)): number {
  const args = parseArgs(argv);
  if (args.root === undefined || args.root === '') {
    usageError('invalid or missing --root value');
  }
  const languages = requireEnum<Languages>(
    LANGUAGES,
    'languages',
    args.languages,
  );
  const releaseKinds = parseReleaseKinds(args['release-kinds']);
  const licensePolicy = requireEnum<LicensePolicy>(
    LICENSE_POLICIES,
    'license-policy',
    args['license-policy'],
  );
  const strictness = requireEnum<Strictness>(
    STRICTNESS,
    'strictness',
    args.strictness,
  );
  if (args.today !== undefined && !validDate(args.today)) {
    usageError(`invalid --today value ${args.today}; expected YYYY-MM-DD`);
  }
  const repositoryVisibility =
    args['repository-visibility'] === undefined ||
    args['repository-visibility'] === ''
      ? undefined
      : requireEnum<RepositoryVisibility>(
          REPOSITORY_VISIBILITIES,
          'repository-visibility',
          args['repository-visibility'],
        );
  const repositoryName =
    args['repository-name'] === '' ? undefined : args['repository-name'];
  const exceptions = args.exceptions ?? '';
  if (
    path.isAbsolute(exceptions) ||
    exceptions.split(/[\\/]+/).includes('..')
  ) {
    usageError(
      `--exceptions must be a path relative to --root without ..: ${exceptions}`,
    );
  }
  let root: string;
  try {
    root = resolveRoot(args.root, process.cwd(), process.env.GITHUB_WORKSPACE);
  } catch (error) {
    usageError(error instanceof Error ? error.message : String(error));
  }

  const result = runConformance({
    root,
    languages,
    releaseKinds,
    licensePolicy,
    strictness,
    exceptions,
    repositoryName,
    repositoryVisibility,
    out: args.out,
    today: args.today,
  });
  if (args.out !== undefined && args.out !== '') {
    mkdirSync(args.out, { recursive: true });
    writeFileSync(path.join(args.out, 'report.md'), result.markdown);
    writeFileSync(path.join(args.out, 'report.json'), result.json);
  }
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary !== undefined && summary !== '') {
    appendFileSync(summary, result.markdown);
  } else {
    process.stdout.write(result.markdown);
  }
  for (const line of result.annotations) {
    console.log(line);
  }
  return result.exitCode;
}

if (import.meta.main) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(
      `::error::${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 2;
  }
}
