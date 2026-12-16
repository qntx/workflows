import type { CheckContext, Finding } from '../types';
import { finding } from './util';

export function checkRequiredFiles(ctx: CheckContext): Finding[] {
  const findings: Finding[] = [];
  if (!ctx.repo.hasTracked('AGENTS.md')) {
    findings.push(
      finding(
        'required-files',
        'AGENTS.md',
        'AGENTS.md is missing at the repository root',
      ),
    );
  }
  return findings;
}
