import { isRecord, type CheckContext, type Finding } from '../types';
import {
  finding,
  globMatch,
  symlinkedConfig,
  normalizeDependabotPattern,
  normalizedDirectory,
} from './util';

const ECOSYSTEMS: Array<[string, string]> = [
  ['bun.lock', 'bun'],
  ['package-lock.json', 'npm'],
  ['Cargo.lock', 'cargo'],
  ['uv.lock', 'uv'],
  ['go.mod', 'gomod'],
  ['rust-toolchain.toml', 'rust-toolchain'],
];

function dependabotPath(ctx: CheckContext): string | null {
  if (ctx.repo.hasTracked('.github/dependabot.yml')) {
    return '.github/dependabot.yml';
  }
  if (ctx.repo.hasTracked('.github/dependabot.yaml')) {
    return '.github/dependabot.yaml';
  }
  return null;
}

function entryCovers(
  update: unknown,
  ecosystem: string,
  directory: string,
): boolean {
  if (!isRecord(update) || update['package-ecosystem'] !== ecosystem) {
    return false;
  }
  const patterns: string[] = [];
  if (typeof update.directory === 'string') {
    patterns.push(update.directory);
  }
  if (Array.isArray(update.directories)) {
    for (const value of update.directories) {
      if (typeof value === 'string') {
        patterns.push(value);
      }
    }
  }
  return patterns.some((pattern) => {
    const normalized = normalizeDependabotPattern(pattern);
    return normalized === directory || globMatch(normalized, directory);
  });
}

export function checkDependabot(ctx: CheckContext): Finding[] {
  const required = new Map<
    string,
    { ecosystem: string; directory: string; source: string }
  >();
  const add = (ecosystem: string, directory: string, source: string): void => {
    required.set(`${ecosystem}\0${directory}`, {
      ecosystem,
      directory,
      source,
    });
  };

  if (
    ctx.repo
      .trackedFiles()
      .some((file) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(file))
  ) {
    add('github-actions', '/', '.github/workflows');
  }
  for (const file of ctx.repo.trackedFiles()) {
    if (/(?:^|\/)action\.ya?ml$/.test(file)) {
      add('github-actions', normalizedDirectory(file), file);
    }
    const base = file.slice(file.lastIndexOf('/') + 1);
    for (const [name, ecosystem] of ECOSYSTEMS) {
      if (base === name) {
        add(ecosystem, normalizedDirectory(file), file);
      }
    }
  }

  const path = dependabotPath(ctx);
  if (path === null) {
    return [
      finding(
        'dependabot',
        '.github/dependabot.yml',
        'dependabot configuration is missing',
      ),
    ];
  }
  const symlinked = symlinkedConfig(ctx, path, 'dependabot');
  if (symlinked !== null) {
    return [symlinked];
  }
  const text = ctx.repo.read(path);
  if (text === null) {
    return [finding('dependabot', path, 'required file is missing')];
  }
  let parsed: unknown;
  try {
    parsed = Bun.YAML.parse(text);
  } catch (error) {
    return [
      finding(
        'dependabot',
        path,
        `YAML parse error: ${error instanceof Error ? error.message : String(error)}`,
      ),
    ];
  }
  if (
    !isRecord(parsed) ||
    parsed.version !== 2 ||
    !Array.isArray(parsed.updates)
  ) {
    return [
      finding(
        'dependabot',
        path,
        'dependabot configuration must contain version: 2 and an updates list',
      ),
    ];
  }

  const findings: Finding[] = [];
  for (const requirement of required.values()) {
    if (
      !parsed.updates.some((update) =>
        entryCovers(update, requirement.ecosystem, requirement.directory),
      )
    ) {
      findings.push(
        finding(
          'dependabot',
          requirement.source,
          `${path} has no ${requirement.ecosystem} entry covering ${requirement.directory}`,
        ),
      );
    }
  }
  return findings;
}
