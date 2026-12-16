import type { CheckContext, Finding } from '../types';
import { finding } from './util';

const LOCK_NAMES = new Set([
  'bun.lock',
  'bun.lockb',
  'package-lock.json',
  'Cargo.lock',
  'uv.lock',
]);

export function checkLockfiles(ctx: CheckContext): Finding[] {
  const findings: Finding[] = [];
  const requireLock = (source: string, lock: string): void => {
    if (ctx.repo.hasTracked(source) && !ctx.repo.hasTracked(lock)) {
      findings.push(
        finding('lockfiles', lock, `root ${source} requires a tracked ${lock}`),
      );
    }
  };
  requireLock('package.json', 'bun.lock');
  requireLock('Cargo.toml', 'Cargo.lock');
  requireLock('pyproject.toml', 'uv.lock');

  for (const file of ctx.repo.files) {
    const base = file.slice(file.lastIndexOf('/') + 1);
    if (LOCK_NAMES.has(base) && !ctx.repo.hasTracked(file)) {
      findings.push(finding('lockfiles', file, 'exists but is not committed'));
    }
  }
  for (const file of ctx.repo.trackedFiles()) {
    if (file.endsWith('bun.lockb')) {
      findings.push(
        finding(
          'lockfiles',
          file,
          'binary bun.lockb; commit the text bun.lock',
        ),
      );
    }
  }
  return findings;
}
