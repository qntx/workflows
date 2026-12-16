import { isRecord, type CheckContext, type Finding } from '../types';
import { finding } from './util';

const VERSION_COMMENT = /^v?\d+(\.\d+){0,2}([-+][0-9A-Za-z.-]+)?$/;
const FULL_VERSION = /^v\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/;
const SHA_PIN =
  /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.\/-]+)?@[0-9a-f]{40}$/;
const DOCKER_PIN = /^docker:\/\/.+@sha256:[0-9a-f]{64}$/;

interface UseOccurrence {
  value: string;
}

interface UseLine {
  value: string;
  line: number;
  comment: string | null;
  used: boolean;
}

function collectUses(value: unknown, out: UseOccurrence[]): void {
  if (!isRecord(value)) {
    return;
  }
  if (isRecord(value.jobs)) {
    for (const job of Object.values(value.jobs)) {
      if (!isRecord(job)) {
        continue;
      }
      if (typeof job.uses === 'string') {
        out.push({ value: job.uses });
      }
      if (Array.isArray(job.steps)) {
        for (const step of job.steps) {
          if (isRecord(step) && typeof step.uses === 'string') {
            out.push({ value: step.uses });
          }
        }
      }
    }
  }
  if (isRecord(value.runs) && Array.isArray(value.runs.steps)) {
    for (const step of value.runs.steps) {
      if (isRecord(step) && typeof step.uses === 'string') {
        out.push({ value: step.uses });
      }
    }
  }
}

function scanUseLines(text: string): UseLine[] {
  const out: UseLine[] = [];
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const match =
      /^\s*(?:-\s+)?uses:\s*(['"]?)([^'"\s#]+)\1\s*(?:#\s*(.*))?$/.exec(line);
    if (match !== null) {
      out.push({
        value: match[2] ?? '',
        line: index + 1,
        comment: match[3]?.trim() ?? null,
        used: false,
      });
      continue;
    }
    const loose = /^\s*(?:-\s+)?uses:\s*(.+?)\s*(?:#\s*(.*))?$/.exec(line);
    if (loose !== null) {
      const raw = (loose[1] ?? '').trim();
      const unquoted = raw.replace(/^['"]|['"]$/g, '');
      out.push({
        value: unquoted,
        line: index + 1,
        comment: loose[2]?.trim() ?? null,
        used: false,
      });
    }
  }
  return out;
}

function locateLine(
  lines: UseLine[],
  occurrence: UseOccurrence,
): UseLine | null {
  const exact = lines.find(
    (line) => !line.used && line.value === occurrence.value,
  );
  if (exact !== undefined) {
    exact.used = true;
    return exact;
  }
  return null;
}

function validateOccurrence(
  path: string,
  occurrence: UseOccurrence,
  line: UseLine | null,
): Finding | null {
  const value = occurrence.value;
  if (value.startsWith('./') || value.startsWith('$/')) {
    return null;
  }
  if (line === null) {
    return finding(
      'pinned-uses',
      path,
      `uses ${value} could not be located on a source line`,
    );
  }
  const location = `line ${line.line}`;
  if (value.startsWith('docker://')) {
    if (!DOCKER_PIN.test(value)) {
      return finding(
        'pinned-uses',
        path,
        `uses ${value} at ${location} is not pinned to @sha256:<64 lowercase hex digest>`,
      );
    }
  } else if (!SHA_PIN.test(value)) {
    return finding(
      'pinned-uses',
      path,
      `uses ${value} at ${location} is not pinned to a 40-character lowercase commit SHA`,
    );
  }
  const token = line.comment?.split(/\s+/)[0];
  if (token === undefined || token === '') {
    return finding(
      'pinned-uses',
      path,
      `uses ${value} at ${location} is missing a same-line version comment`,
    );
  }
  if (!VERSION_COMMENT.test(token)) {
    return finding(
      'pinned-uses',
      path,
      `uses ${value} at ${location} has a non-version comment token ${token}`,
    );
  }
  if (value.startsWith('qntx/') && !FULL_VERSION.test(token)) {
    return finding(
      'pinned-uses',
      path,
      `uses ${value} at ${location} must carry a full vX.Y.Z version comment`,
    );
  }
  return null;
}

export function checkPinnedUses(ctx: CheckContext): Finding[] {
  const workflowFiles = ctx.repo
    .trackedFiles()
    .filter(
      (file) =>
        /^\.github\/workflows\/[^/]+\.ya?ml$/.test(file) ||
        /(?:^|\/)action\.ya?ml$/.test(file),
    );
  const findings: Finding[] = [];
  for (const path of workflowFiles) {
    const text = ctx.repo.read(path);
    if (text === null) {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = Bun.YAML.parse(text);
    } catch (error) {
      findings.push(
        finding(
          'pinned-uses',
          path,
          `YAML parse error: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
      continue;
    }
    const occurrences: UseOccurrence[] = [];
    collectUses(parsed, occurrences);
    const lines = scanUseLines(text);
    for (const occurrence of occurrences) {
      const line = locateLine(lines, occurrence);
      const failure = validateOccurrence(path, occurrence, line);
      if (failure !== null) {
        findings.push(failure);
      }
    }
  }
  return findings;
}
