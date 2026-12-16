import path from 'node:path';
import { isRecord, type CheckContext, type Finding } from '../types';
import { finding, parseJsoncFile } from './util';

const REQUIRED = '@qntx/tsconfig/configs/strictest.json';

function resolveExtends(fromFile: string, specifier: string): string {
  const base =
    specifier.startsWith('./') || specifier.startsWith('../')
      ? path.posix.normalize(
          path.posix.join(path.posix.dirname(fromFile), specifier),
        )
      : specifier;
  return base.replace(/^\.\//, '');
}

export function checkTsconfig(ctx: CheckContext): Finding[] {
  const findings: Finding[] = [];
  if (!ctx.repo.hasTracked('tsconfig.json')) {
    return [
      finding('tsconfig', 'tsconfig.json', 'root tsconfig.json is missing'),
    ];
  }
  let requiredCount = 0;
  const seen = new Set<string>();

  const visit = (file: string): void => {
    if (seen.has(file)) {
      return;
    }
    seen.add(file);
    const candidates = ctx.repo.hasTracked(file)
      ? [file]
      : ctx.repo.hasTracked(`${file}.json`)
        ? [`${file}.json`]
        : [];
    if (candidates.length === 0) {
      findings.push(
        finding('tsconfig', file, `extends target ${file} is missing`),
      );
      return;
    }
    const actual = candidates[0] ?? file;
    const parsed = parseJsoncFile(ctx, actual, 'tsconfig');
    if (parsed.error !== undefined) {
      findings.push(parsed.error);
      return;
    }
    if (!isRecord(parsed.value)) {
      findings.push(
        finding('tsconfig', actual, 'tsconfig must contain a JSON object'),
      );
      return;
    }
    const extendValues = Array.isArray(parsed.value.extends)
      ? parsed.value.extends
      : typeof parsed.value.extends === 'string'
        ? [parsed.value.extends]
        : [];
    for (const specifier of extendValues) {
      if (typeof specifier !== 'string') {
        findings.push(
          finding('tsconfig', actual, 'extends entries must be strings'),
        );
        continue;
      }
      if (specifier === REQUIRED) {
        requiredCount += 1;
      } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
        visit(resolveExtends(actual, specifier));
      }
    }
  };

  visit('tsconfig.json');
  if (requiredCount !== 1) {
    findings.push(
      finding(
        'tsconfig',
        'tsconfig.json',
        `extends chain must include ${REQUIRED} exactly once (found ${requiredCount})`,
      ),
    );
  }
  return findings;
}
