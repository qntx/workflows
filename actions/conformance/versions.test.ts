import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRecord } from './lib/types';

const actionDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(actionDir, '../..');
const versions = JSON.parse(
  readFileSync(path.join(actionDir, 'versions.json'), 'utf8'),
) as {
  toolchains: Record<string, string>;
  packages: Record<string, string>;
};

function yamlFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((file) => file.endsWith('.yml'))
    .map((file) => path.join(dir, file));
}

function setupUvVersions(file: string): unknown[] {
  const parsed = Bun.YAML.parse(readFileSync(file, 'utf8'));
  const out: unknown[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const entry of value) {
        visit(entry);
      }
      return;
    }
    if (!isRecord(value)) {
      return;
    }
    if (
      typeof value.uses === 'string' &&
      value.uses.startsWith('astral-sh/setup-uv@') &&
      isRecord(value.with)
    ) {
      out.push(value.with.version);
    }
    for (const child of Object.values(value)) {
      if (isRecord(child) || Array.isArray(child)) {
        visit(child);
      }
    }
  };
  visit(parsed);
  return out;
}

describe('versions.json is the toolchain source of truth', () => {
  test('every astral-sh/setup-uv step uses the versions.json uv version', () => {
    const files = [
      ...yamlFiles(path.join(repoRoot, '.github/workflows')),
      ...readdirSync(path.join(repoRoot, 'actions'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) =>
          path.join(repoRoot, 'actions', entry.name, 'action.yml'),
        )
        .filter((file) => existsSync(file)),
    ];
    const seen: string[] = [];
    for (const file of files) {
      for (const version of setupUvVersions(file)) {
        seen.push(file);
        expect(version).toBe(versions.toolchains.uv);
      }
    }
    expect(seen.length).toBeGreaterThan(0);
  });

  test('.github/nightly-toolchain matches rust-nightly', () => {
    expect(
      readFileSync(
        path.join(repoRoot, '.github/nightly-toolchain'),
        'utf8',
      ).trim(),
    ).toBe(versions.toolchains['rust-nightly']);
  });

  test('all versions.json values are exact', () => {
    for (const [name, value] of Object.entries(versions.toolchains)) {
      if (name === 'rust-nightly') {
        expect(value).toMatch(/^nightly-\d{4}-\d{2}-\d{2}$/);
      } else {
        expect(value).toMatch(/^\d+\.\d+\.\d+$/);
      }
    }
    for (const value of Object.values(versions.packages)) {
      expect(value).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });
});
