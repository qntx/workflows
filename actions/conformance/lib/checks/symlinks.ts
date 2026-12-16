import type { CheckContext, Finding } from '../types';
import { finding } from './util';

export function checkSymlinks(ctx: CheckContext): Finding[] {
  const findings: Finding[] = [];
  for (const path of [...ctx.repo.symlinks].sort()) {
    if (ctx.repo.isExternalSymlink(path)) {
      findings.push(
        finding(
          'symlinks',
          path,
          'symlink resolves outside the repository root; not followed',
        ),
      );
    }
  }
  return findings;
}
