import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  CHECK_IDS,
  isRecord,
  type CheckId,
  type ExceptedFinding,
  type Finding,
  type Repository,
} from './types';
import { finding } from './checks/util';

interface ExceptionEntry {
  check: CheckId;
  path: string;
  reason: string;
  expires: string;
  index: number;
}

const KNOWN = new Set<string>(CHECK_IDS.filter((id) => id !== 'exceptions'));

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === (month ?? 1) - 1 &&
    date.getUTCDate() === day
  );
}

function matches(pattern: string, value: string): boolean {
  try {
    return new (
      Bun.Glob as unknown as new (
        glob: string,
        options: { dot: boolean },
      ) => Bun.Glob
    )(pattern, { dot: true }).match(value);
  } catch {
    return false;
  }
}

export function applyExceptions(
  repo: Repository,
  exceptionsPath: string | undefined,
  rawFindings: Finding[],
  today: string,
): {
  findings: Finding[];
  excepted: ExceptedFinding[];
  exceptionFindings: Finding[];
} {
  if (exceptionsPath === undefined || exceptionsPath === '') {
    return { findings: rawFindings, excepted: [], exceptionFindings: [] };
  }
  const displayPath = exceptionsPath;
  const fullPath = path.join(repo.root, exceptionsPath);
  let content: string | null;
  try {
    content = readFileSync(fullPath, 'utf8');
  } catch {
    content = null;
  }
  if (content === null) {
    return {
      findings: rawFindings,
      excepted: [],
      exceptionFindings: [
        finding('exceptions', displayPath, 'exceptions file is missing'),
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = Bun.YAML.parse(content);
  } catch (error) {
    return {
      findings: rawFindings,
      excepted: [],
      exceptionFindings: [
        finding(
          'exceptions',
          displayPath,
          `YAML parse error: ${error instanceof Error ? error.message : String(error)}`,
        ),
      ],
    };
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.exceptions)) {
    return {
      findings: rawFindings,
      excepted: [],
      exceptionFindings: [
        finding(
          'exceptions',
          displayPath,
          'exceptions file must contain an exceptions list',
        ),
      ],
    };
  }

  const exceptionFindings: Finding[] = [];
  const validEntries: ExceptionEntry[] = [];
  for (const [index, entry] of parsed.exceptions.entries()) {
    const label = `entry ${index + 1}`;
    if (!isRecord(entry)) {
      exceptionFindings.push(
        finding('exceptions', displayPath, `${label} must be a mapping`),
      );
      continue;
    }
    const missing = ['check', 'path', 'reason', 'expires'].filter((field) => {
      const value = entry[field];
      return typeof value !== 'string' || value.trim() === '';
    });
    if (missing.length > 0) {
      exceptionFindings.push(
        finding(
          'exceptions',
          displayPath,
          `${label} is missing required field(s): ${missing.join(', ')}`,
        ),
      );
      continue;
    }
    const check = entry.check as string;
    const glob = entry.path as string;
    const reason = entry.reason as string;
    const expires = entry.expires as string;
    let structurallyValid = true;
    if (!KNOWN.has(check)) {
      exceptionFindings.push(
        finding(
          'exceptions',
          displayPath,
          `${label} uses unknown check id ${check}`,
        ),
      );
      structurallyValid = false;
    }
    if (!validDate(expires)) {
      exceptionFindings.push(
        finding(
          'exceptions',
          displayPath,
          `${label} has invalid expires date ${expires}`,
        ),
      );
      structurallyValid = false;
    }
    if (!structurallyValid) {
      continue;
    }
    if (expires < today) {
      exceptionFindings.push(
        finding(
          'exceptions',
          displayPath,
          `${label} expired on ${expires}; remove or renew it`,
        ),
      );
      continue;
    }
    validEntries.push({
      check: check as CheckId,
      path: glob,
      reason,
      expires,
      index,
    });
  }

  const exceptedSet = new Set<Finding>();
  const excepted: ExceptedFinding[] = [];
  for (const entry of validEntries) {
    const matched = rawFindings.filter(
      (item) => item.check === entry.check && matches(entry.path, item.path),
    );
    if (matched.length === 0) {
      exceptionFindings.push(
        finding(
          'exceptions',
          displayPath,
          `entry ${entry.index + 1} matches no finding; stale exception, remove it`,
        ),
      );
      continue;
    }
    for (const item of matched) {
      if (!exceptedSet.has(item)) {
        exceptedSet.add(item);
        excepted.push({
          ...item,
          reason: entry.reason,
          expires: entry.expires,
        });
      }
    }
  }

  return {
    findings: rawFindings.filter((item) => !exceptedSet.has(item)),
    excepted,
    exceptionFindings,
  };
}
