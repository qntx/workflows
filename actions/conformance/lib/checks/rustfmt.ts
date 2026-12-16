import type { CheckContext, Finding } from '../types';
import {
  cargoWorkspace,
  deepEqual,
  finding,
  flatten,
  parseTomlFile,
} from './util';

export function checkRustfmt(ctx: CheckContext): Finding[] {
  const workspace = cargoWorkspace(ctx, 'rustfmt');
  if (workspace.error !== undefined) {
    return [workspace.error];
  }
  const path = ctx.repo.hasTracked('rustfmt.toml')
    ? 'rustfmt.toml'
    : ctx.repo.hasTracked('.rustfmt.toml')
      ? '.rustfmt.toml'
      : 'rustfmt.toml';
  const parsed = parseTomlFile(ctx, path, 'rustfmt');
  if (parsed.error !== undefined) {
    return [parsed.error];
  }
  const actual = flatten(parsed.value);
  const expected = flatten(ctx.templates.rustfmt);
  const findings: Finding[] = [];
  for (const [key, expectedValue] of expected) {
    if (!actual.has(key)) {
      findings.push(finding('rustfmt', path, `missing rustfmt key ${key}`));
    } else if (!deepEqual(actual.get(key), expectedValue)) {
      findings.push(
        finding(
          'rustfmt',
          path,
          `rustfmt key ${key} differs from the template (found ${JSON.stringify(actual.get(key))}, expected ${JSON.stringify(expectedValue)})`,
        ),
      );
    }
  }
  for (const key of actual.keys()) {
    if (!expected.has(key)) {
      findings.push(finding('rustfmt', path, `extra rustfmt key ${key}`));
    }
  }
  return findings;
}
