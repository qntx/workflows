import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Versions } from './types';

function dataPath(path: string): string {
  return fileURLToPath(new URL(`../${path}`, import.meta.url));
}

export function loadVersions(): Versions {
  return JSON.parse(
    readFileSync(dataPath('versions.json'), 'utf8'),
  ) as Versions;
}

export function loadTemplates(): {
  rustfmt: unknown;
  clippy: unknown;
  deny: unknown;
  lints: unknown;
} {
  return {
    rustfmt: Bun.TOML.parse(
      readFileSync(dataPath('templates/rust/rustfmt.toml'), 'utf8'),
    ),
    clippy: Bun.TOML.parse(
      readFileSync(dataPath('templates/rust/clippy.toml'), 'utf8'),
    ),
    deny: Bun.TOML.parse(
      readFileSync(dataPath('templates/rust/deny.toml'), 'utf8'),
    ),
    lints: Bun.TOML.parse(
      readFileSync(dataPath('templates/rust/lints.toml'), 'utf8'),
    ),
  };
}
