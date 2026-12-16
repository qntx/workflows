import { isRecord, type CheckContext, type Finding } from '../types';
import {
  cargoWorkspace,
  deepEqual,
  finding,
  flatten,
  parseTomlFile,
} from './util';

function methodPath(value: unknown): string | null {
  if (typeof value === 'string') {
    return value;
  }
  if (isRecord(value) && typeof value.path === 'string') {
    return value.path;
  }
  return null;
}

export function checkClippy(ctx: CheckContext): Finding[] {
  const workspace = cargoWorkspace(ctx, 'clippy');
  if (workspace.error !== undefined) {
    return [workspace.error];
  }
  const path = ctx.repo.hasTracked('clippy.toml')
    ? 'clippy.toml'
    : ctx.repo.hasTracked('.clippy.toml')
      ? '.clippy.toml'
      : 'clippy.toml';
  const parsed = parseTomlFile(ctx, path, 'clippy');
  if (parsed.error !== undefined) {
    return [parsed.error];
  }
  const findings: Finding[] = [];
  const actual = flatten(parsed.value);
  const expected = flatten(ctx.templates.clippy);
  for (const [key, expectedValue] of expected) {
    if (key === 'disallowed-methods' || key === 'doc-valid-idents') {
      continue;
    }
    if (!actual.has(key)) {
      findings.push(finding('clippy', path, `missing clippy key ${key}`));
    } else if (!deepEqual(actual.get(key), expectedValue)) {
      findings.push(
        finding(
          'clippy',
          path,
          `clippy key ${key} differs from the template (found ${JSON.stringify(actual.get(key))}, expected ${JSON.stringify(expectedValue)})`,
        ),
      );
    }
  }

  const templateMethods = Array.isArray(
    (ctx.templates.clippy as Record<string, unknown>)['disallowed-methods'],
  )
    ? ((ctx.templates.clippy as Record<string, unknown>)[
        'disallowed-methods'
      ] as unknown[])
    : [];
  const actualMethodsValue = isRecord(parsed.value)
    ? parsed.value['disallowed-methods']
    : undefined;
  const actualMethods = Array.isArray(actualMethodsValue)
    ? actualMethodsValue
    : [];
  const actualPaths = new Set(
    actualMethods.map(methodPath).filter((value) => value !== null),
  );
  for (const entry of templateMethods) {
    const method = methodPath(entry);
    if (method !== null && !actualPaths.has(method)) {
      findings.push(
        finding('clippy', path, `missing disallowed-methods entry ${method}`),
      );
    }
  }

  const templateIdents = Array.isArray(
    (ctx.templates.clippy as Record<string, unknown>)['doc-valid-idents'],
  )
    ? ((ctx.templates.clippy as Record<string, unknown>)[
        'doc-valid-idents'
      ] as unknown[])
    : [];
  const actualIdentsValue = isRecord(parsed.value)
    ? parsed.value['doc-valid-idents']
    : undefined;
  const actualIdents = new Set(
    Array.isArray(actualIdentsValue) ? actualIdentsValue : [],
  );
  for (const ident of templateIdents) {
    if (!actualIdents.has(ident)) {
      findings.push(
        finding(
          'clippy',
          path,
          `missing doc-valid-idents entry ${String(ident)}`,
        ),
      );
    }
  }

  for (const key of actual.keys()) {
    if (!expected.has(key) && key !== 'disallowed-types') {
      findings.push(
        finding(
          'clippy',
          path,
          `extra clippy key ${key} could relax a threshold`,
        ),
      );
    }
  }
  return findings;
}
