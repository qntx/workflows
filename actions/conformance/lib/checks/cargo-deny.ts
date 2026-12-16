import { isRecord, type CheckContext, type Finding } from '../types';
import {
  cargoWorkspace,
  deepEqual,
  finding,
  flatten,
  parseTomlFile,
} from './util';

function getPath(value: unknown, dotted: string): unknown {
  let current = value;
  for (const part of dotted.split('.')) {
    if (!isRecord(current)) {
      return undefined;
    }
    current = current[part];
  }
  return current;
}

export function checkCargoDeny(ctx: CheckContext): Finding[] {
  const workspace = cargoWorkspace(ctx, 'cargo-deny');
  if (workspace.error !== undefined) {
    return [workspace.error];
  }
  const parsed = parseTomlFile(ctx, 'deny.toml', 'cargo-deny');
  if (parsed.error !== undefined) {
    return [parsed.error];
  }
  const findings: Finding[] = [];
  const actual = flatten(parsed.value);
  const expected = flatten(ctx.templates.deny);
  for (const [key, expectedValue] of expected) {
    if (key === 'licenses.allow') {
      continue;
    }
    if (key === 'advisories.db-path' || key === 'advisories.db-urls') {
      if (actual.has(key) && !deepEqual(actual.get(key), expectedValue)) {
        findings.push(
          finding(
            'cargo-deny',
            'deny.toml',
            `${key} differs from the template`,
          ),
        );
      }
      continue;
    }
    if (!actual.has(key)) {
      findings.push(
        finding('cargo-deny', 'deny.toml', `missing cargo-deny key ${key}`),
      );
    } else if (!deepEqual(actual.get(key), expectedValue)) {
      findings.push(
        finding(
          'cargo-deny',
          'deny.toml',
          `cargo-deny key ${key} differs from the template (found ${JSON.stringify(actual.get(key))}, expected ${JSON.stringify(expectedValue)})`,
        ),
      );
    }
  }

  const allowed = getPath(parsed.value, 'licenses.allow');
  const templateAllowed = getPath(ctx.templates.deny, 'licenses.allow');
  const allowedList = Array.isArray(allowed) ? allowed : [];
  const templateList = new Set(
    Array.isArray(templateAllowed) ? templateAllowed : [],
  );
  if (allowedList.length === 0) {
    findings.push(
      finding(
        'cargo-deny',
        'deny.toml',
        'licenses.allow must be a non-empty subset of the template',
      ),
    );
  }
  for (const license of allowedList) {
    if (!templateList.has(license)) {
      findings.push(
        finding(
          'cargo-deny',
          'deny.toml',
          `license ${String(license)} is outside the template and requires owner/legal review`,
        ),
      );
    }
  }
  return findings;
}
