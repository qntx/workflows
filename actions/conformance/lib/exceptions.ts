import {
  CHECK_IDS,
  isRecord,
  type AppliedException,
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

function dateAfter(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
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

function narrowPath(glob: string): boolean {
  if (
    glob.startsWith('/') ||
    /^[A-Za-z]:[\\/]/.test(glob) ||
    glob.split('/').includes('..') ||
    /[\[\]{}!\\]/.test(glob)
  ) {
    return false;
  }
  const segments = glob.split('/');
  if (segments.includes('**')) {
    return false;
  }
  const directories = segments.slice(0, -1);
  if (directories.some((segment) => /[*?]/.test(segment))) {
    return false;
  }
  const filename = segments.at(-1) ?? '';
  if (segments.length === 1 && /[*?]/.test(filename)) {
    return false;
  }
  return /[^*?/]/.test(glob);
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
  appliedExceptions: AppliedException[];
} {
  const none = {
    findings: rawFindings,
    excepted: [],
    exceptionFindings: [],
    appliedExceptions: [],
  };
  if (exceptionsPath === undefined || exceptionsPath === '') {
    return none;
  }
  const displayPath = exceptionsPath;
  if (repo.isSymlink(displayPath)) {
    return {
      ...none,
      exceptionFindings: [
        finding(
          'exceptions',
          displayPath,
          'exceptions file is a symlink; not read',
        ),
      ],
    };
  }
  const content = repo.read(displayPath);
  if (content === null) {
    return {
      ...none,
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
      ...none,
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
      ...none,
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
  const seenEntries = new Map<string, number>();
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
    let valid = true;
    if (!KNOWN.has(check)) {
      exceptionFindings.push(
        finding(
          'exceptions',
          displayPath,
          check === 'exceptions'
            ? `${label} must not use the exceptions check`
            : `${label} uses unknown check id ${check}`,
        ),
      );
      valid = false;
    }
    if (!narrowPath(glob)) {
      exceptionFindings.push(
        finding(
          'exceptions',
          displayPath,
          `${label} path must name a concrete path or narrow glob, not ${glob}`,
        ),
      );
      valid = false;
    }
    if (!validDate(expires)) {
      exceptionFindings.push(
        finding(
          'exceptions',
          displayPath,
          `${label} has invalid expires date ${expires}`,
        ),
      );
      valid = false;
    }
    if (!valid) {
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
    const maximum = dateAfter(today, 180);
    if (expires > maximum) {
      exceptionFindings.push(
        finding(
          'exceptions',
          displayPath,
          `${label} expires ${expires}, more than 180 days after ${today}; use ${maximum} or earlier`,
        ),
      );
      continue;
    }
    const key = `${check}\0${glob}`;
    const firstIndex = seenEntries.get(key);
    if (firstIndex !== undefined) {
      exceptionFindings.push(
        finding(
          'exceptions',
          displayPath,
          `${label} duplicates entry ${firstIndex + 1} for ${check} at ${glob}`,
        ),
      );
      continue;
    }
    seenEntries.set(key, index);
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
  const appliedExceptions: AppliedException[] = [];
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
    appliedExceptions.push({
      entry: entry.index + 1,
      check: entry.check,
      path: entry.path,
      reason: entry.reason,
      expires: entry.expires,
      matched: matched.length,
    });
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
    appliedExceptions,
  };
}
