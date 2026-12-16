import { isRecord, type CheckContext, type Finding } from '../types';
import { finding, symlinkedConfig } from './util';

const EXACT = /^\d+\.\d+\.\d+$/;

function firstToken(text: string): string {
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed !== '') {
      return trimmed.split(/\s+/)[0] ?? '';
    }
  }
  return '';
}

function exactFinding(
  path: string,
  found: string,
  expected: string,
  source: string,
): Finding | null {
  if (!EXACT.test(found) || found !== expected) {
    return finding(
      'version-files',
      path,
      `${source} version is ${found === '' ? '<empty>' : found}; expected exact ${expected} from versions.json`,
    );
  }
  return null;
}

function packageBunVersions(value: unknown): string[] {
  if (!isRecord(value)) {
    return [];
  }
  const out: string[] = [];
  if (
    typeof value.packageManager === 'string' &&
    value.packageManager.startsWith('bun@')
  ) {
    out.push(value.packageManager.slice('bun@'.length));
  }
  if (isRecord(value.devEngines)) {
    const manager = value.devEngines.packageManager;
    if (isRecord(manager) && manager.name === 'bun') {
      out.push(typeof manager.version === 'string' ? manager.version : '');
    }
  }
  return out;
}

export function checkVersionFiles(ctx: CheckContext): Finding[] {
  const findings: Finding[] = [];
  const expected = ctx.versions.toolchains;
  for (const path of ctx.repo.trackedFiles()) {
    const base = path.slice(path.lastIndexOf('/') + 1);
    const symlinked = symlinkedConfig(ctx, path, 'version-files');
    if (
      symlinked !== null &&
      (base === '.bun-version' ||
        base === '.node-version' ||
        base === '.python-version' ||
        base === 'rust-toolchain' ||
        base === 'rust-toolchain.toml' ||
        base === 'package.json' ||
        path === '.github/nightly-toolchain')
    ) {
      findings.push(symlinked);
      continue;
    }
    if (
      base === '.bun-version' ||
      base === '.node-version' ||
      base === '.python-version'
    ) {
      const text = ctx.repo.read(path);
      if (text === null) {
        continue;
      }
      const found = firstToken(text);
      const wanted =
        base === '.bun-version'
          ? expected.bun
          : base === '.node-version'
            ? expected.node
            : expected.python;
      const failure = exactFinding(path, found, wanted, base);
      if (failure !== null) {
        findings.push(failure);
      }
    }
    if (path === '.github/nightly-toolchain') {
      const nightlyText = ctx.repo.read(path);
      if (nightlyText === null) {
        continue;
      }
      const found = firstToken(nightlyText);
      if (found !== expected['rust-nightly']) {
        findings.push(
          finding(
            'version-files',
            path,
            `rust nightly version is ${found === '' ? '<empty>' : found}; expected ${expected['rust-nightly']} from versions.json`,
          ),
        );
      }
    }
    if (base === 'rust-toolchain') {
      findings.push(
        finding(
          'version-files',
          path,
          'use rust-toolchain.toml instead of legacy rust-toolchain',
        ),
      );
    }
    if (base === 'rust-toolchain.toml') {
      const text = ctx.repo.read(path);
      if (text === null) {
        continue;
      }
      try {
        const parsed = Bun.TOML.parse(text);
        const toolchain =
          isRecord(parsed) && isRecord(parsed.toolchain)
            ? parsed.toolchain
            : {};
        const channel =
          typeof toolchain.channel === 'string' ? toolchain.channel : '';
        if (channel.startsWith('nightly')) {
          if (channel !== expected['rust-nightly']) {
            findings.push(
              finding(
                'version-files',
                path,
                `rust nightly channel is ${channel}; expected ${expected['rust-nightly']} from versions.json`,
              ),
            );
          }
        } else if (!EXACT.test(channel) || channel !== expected.rust) {
          findings.push(
            finding(
              'version-files',
              path,
              `rust channel is ${channel === '' ? '<missing>' : channel}; expected exact ${expected.rust} from versions.json`,
            ),
          );
        } else {
          const components = Array.isArray(toolchain.components)
            ? toolchain.components
            : [];
          for (const component of ['rustfmt', 'clippy']) {
            if (!components.includes(component)) {
              findings.push(
                finding(
                  'version-files',
                  path,
                  `stable rust toolchain is missing component ${component}`,
                ),
              );
            }
          }
        }
      } catch (error) {
        findings.push(
          finding(
            'version-files',
            path,
            `TOML parse error: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
      }
    }
    if (base === 'package.json') {
      const text = ctx.repo.read(path);
      if (text === null) {
        continue;
      }
      try {
        const parsed = Bun.JSONC.parse(text);
        for (const found of packageBunVersions(parsed)) {
          const failure = exactFinding(
            path,
            found,
            expected.bun,
            'Bun packageManager',
          );
          if (failure !== null) {
            findings.push(failure);
          }
        }
      } catch (error) {
        findings.push(
          finding(
            'version-files',
            path,
            `JSON parse error: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
      }
    }
  }
  return findings;
}
