import path from 'node:path';
import { isRecord, type CheckContext, type Finding } from '../types';
import { cargoWorkspace, finding, globMatch, parseTomlFile } from './util';

const LEVELS = new Map([
  ['allow', 0],
  ['warn', 1],
  ['deny', 2],
  ['forbid', 3],
]);

interface LintValue {
  level: string;
  priority: number;
}

function normalizeLint(value: unknown): LintValue | null {
  if (typeof value === 'string') {
    return { level: value, priority: 0 };
  }
  if (isRecord(value) && typeof value.level === 'string') {
    return {
      level: value.level,
      priority: typeof value.priority === 'number' ? value.priority : 0,
    };
  }
  return null;
}

function lintSections(value: unknown): Map<string, Map<string, unknown>> {
  const out = new Map<string, Map<string, unknown>>();
  if (
    !isRecord(value) ||
    !isRecord(value.workspace) ||
    !isRecord(value.workspace.lints)
  ) {
    return out;
  }
  for (const [tool, lints] of Object.entries(value.workspace.lints)) {
    const entries = new Map<string, unknown>();
    if (isRecord(lints)) {
      for (const [name, lint] of Object.entries(lints)) {
        entries.set(name, lint);
      }
    }
    out.set(tool, entries);
  }
  return out;
}

function memberPatterns(value: unknown, key: string): string[] {
  if (
    !isRecord(value) ||
    !isRecord(value.workspace) ||
    !Array.isArray(value.workspace[key])
  ) {
    return [];
  }
  return value.workspace[key].filter(
    (entry): entry is string => typeof entry === 'string',
  );
}

function patternMatches(pattern: string, directory: string): boolean {
  const normalized = pattern.replace(/^\.\//, '').replace(/\/+$/, '');
  return normalized === directory || globMatch(normalized, directory);
}

export function checkWorkspaceLints(ctx: CheckContext): Finding[] {
  const workspace = cargoWorkspace(ctx, 'workspace-lints');
  if (workspace.error !== undefined) {
    return [workspace.error];
  }
  const cargo = workspace.cargo;
  const findings: Finding[] = [];
  const expected = lintSections(ctx.templates.lints);
  const actual = lintSections(cargo);
  for (const [tool, lints] of expected) {
    const actualLints = actual.get(tool) ?? new Map<string, unknown>();
    for (const [name, expectedValue] of lints) {
      const wanted = normalizeLint(expectedValue);
      const found = normalizeLint(actualLints.get(name));
      if (wanted === null) {
        continue;
      }
      if (found === null) {
        findings.push(
          finding(
            'workspace-lints',
            'Cargo.toml',
            `missing workspace lint ${tool}.${name}`,
          ),
        );
        continue;
      }
      const wantedLevel = LEVELS.get(wanted.level) ?? -1;
      const foundLevel = LEVELS.get(found.level) ?? -1;
      if (foundLevel < wantedLevel || found.priority !== wanted.priority) {
        findings.push(
          finding(
            'workspace-lints',
            'Cargo.toml',
            `workspace lint ${tool}.${name} is ${found.level} priority ${found.priority}; expected at least ${wanted.level} priority ${wanted.priority}`,
          ),
        );
      }
    }
  }

  if (!isRecord(cargo) || !isRecord(cargo.workspace)) {
    return findings;
  }
  const includes = memberPatterns(cargo, 'members');
  const excludes = memberPatterns(cargo, 'exclude');
  const memberDirs = new Set<string>();
  for (const file of ctx.repo.trackedFiles()) {
    if (!/(^|\/)Cargo\.toml$/.test(file) || file === 'Cargo.toml') {
      continue;
    }
    const dir = path.posix.dirname(file);
    const included = includes.some((pattern) => patternMatches(pattern, dir));
    const excluded = excludes.some((pattern) => patternMatches(pattern, dir));
    if (included && !excluded) {
      memberDirs.add(dir);
    }
  }
  for (const dir of [...memberDirs].sort()) {
    const file = `${dir}/Cargo.toml`;
    const parsed = parseTomlFile(ctx, file, 'workspace-lints');
    if (parsed.error !== undefined) {
      findings.push(parsed.error);
      continue;
    }
    const lints =
      isRecord(parsed.value) && isRecord(parsed.value.lints)
        ? parsed.value.lints
        : null;
    if (lints === null || lints.workspace !== true) {
      findings.push(
        finding(
          'workspace-lints',
          file,
          'workspace member must set [lints] workspace = true',
        ),
      );
    }
  }
  return findings;
}
