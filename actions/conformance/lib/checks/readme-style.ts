import type { CheckContext, Finding } from '../types';
import { finding, symlinkedConfig } from './util';

interface Heading {
  level: number;
  text: string;
  line: number;
}

interface Fence {
  marker: string;
  length: number;
}

function updateCommentState(line: string, inComment: boolean): boolean {
  let rest = line;
  let inside = inComment;
  while (rest.length > 0) {
    if (inside) {
      const end = rest.indexOf('-->');
      if (end === -1) {
        return true;
      }
      rest = rest.slice(end + 3);
      inside = false;
    } else {
      const start = rest.indexOf('<!--');
      if (start === -1) {
        return false;
      }
      rest = rest.slice(start + 4);
      inside = true;
    }
  }
  return inside;
}

function openingFence(line: string): Fence | null {
  const match = /^ {0,3}(`{3,}|~{3,})/.exec(line);
  const marks = match?.[1] ?? '';
  return marks === '' ? null : { marker: marks[0] ?? '', length: marks.length };
}

function closingFence(line: string, fence: Fence): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  const marks = match?.[1] ?? '';
  return (
    marks !== '' &&
    (marks[0] ?? '') === fence.marker &&
    marks.length >= fence.length
  );
}

function parseHeading(line: string, lineNumber: number): Heading | null {
  const match = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$/.exec(line);
  const marks = match?.[1] ?? '';
  if (match === null || marks === '') {
    return null;
  }
  const text = (match[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '').trim();
  return { level: marks.length, text, line: lineNumber };
}

function scanMarkdown(lines: string[]): {
  headings: Heading[];
  contentLines: string[];
} {
  const headings: Heading[] = [];
  const contentLines: string[] = [];
  let inComment = false;
  let fence: Fence | null = null;
  for (const [index, line] of lines.entries()) {
    if (fence !== null) {
      contentLines.push('');
      if (closingFence(line, fence)) {
        fence = null;
      }
      continue;
    }
    if (inComment) {
      contentLines.push('');
      inComment = updateCommentState(line, true);
      continue;
    }
    const opened = openingFence(line);
    if (opened !== null) {
      contentLines.push('');
      fence = opened;
      continue;
    }
    contentLines.push(line);
    const heading = parseHeading(line, index + 1);
    if (heading !== null) {
      headings.push(heading);
    }
    inComment = updateCommentState(line, false);
  }
  return { headings, contentLines };
}

function consumePrefixLine(
  line: string,
  inComment: boolean,
): { ok: boolean; inComment: boolean } {
  let rest = line;
  let inside = inComment;
  for (;;) {
    if (inside) {
      const end = rest.indexOf('-->');
      if (end === -1) {
        return { ok: true, inComment: true };
      }
      rest = rest.slice(end + 3);
      inside = false;
      continue;
    }
    const start = rest.indexOf('<!--');
    if (start === -1) {
      return { ok: rest.trim() === '', inComment: false };
    }
    if (rest.slice(0, start).trim() !== '') {
      return { ok: false, inComment: false };
    }
    rest = rest.slice(start + 4);
    inside = true;
  }
}

function contentBeforeTitle(lines: string[], titleLine: number): boolean {
  let inComment = false;
  for (const line of lines.slice(0, titleLine - 1)) {
    const consumed = consumePrefixLine(line, inComment);
    if (!consumed.ok) {
      return true;
    }
    inComment = consumed.inComment;
  }
  return false;
}

function hasRootLicenseFile(ctx: CheckContext): boolean {
  return ctx.repo
    .trackedFiles()
    .some((file) => !file.includes('/') && file.startsWith('LICENSE'));
}

export function checkReadmeStyle(ctx: CheckContext): Finding[] {
  const path = 'README.md';
  const symlinked = symlinkedConfig(ctx, path, 'readme-style');
  if (symlinked !== null) {
    return [symlinked];
  }
  const text = ctx.repo.hasTracked(path) ? ctx.repo.read(path) : null;
  if (text === null) {
    return [
      finding(
        'readme-style',
        path,
        'README.md is missing at the repository root',
      ),
    ];
  }

  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const scanned = scanMarkdown(lines);
  const headings = scanned.headings;
  const findings: Finding[] = [];
  const firstHeading = headings[0];
  if (
    firstHeading === undefined ||
    firstHeading.level !== 1 ||
    firstHeading.text === ''
  ) {
    findings.push(
      finding(
        'readme-style',
        path,
        'first heading must be the level-one # <name> title',
      ),
    );
  }

  const title = headings.find((heading) => heading.level === 1);
  if (title !== undefined && contentBeforeTitle(lines, title.line)) {
    findings.push(
      finding(
        'readme-style',
        path,
        'content precedes the # <name> title; only HTML comments may appear before it',
      ),
    );
  }

  for (const heading of headings) {
    if (heading.level === 2 && heading.text !== 'License') {
      findings.push(
        finding(
          'readme-style',
          path,
          `level-two section ## ${heading.text} is not allowed; only ## License may appear`,
        ),
      );
    }
  }

  const trimmed = scanned.contentLines.map((line) => line.trim());
  if (
    !trimmed.some((line) =>
      /^A \*\*\[QuantX\]\(https:\/\/qntx\.org\)\*\* (?:open-source )?project\.$/.test(
        line,
      ),
    )
  ) {
    findings.push(
      finding(
        'readme-style',
        path,
        'missing QuantX footer line: A **[QuantX](https://qntx.org)** project. or A **[QuantX](https://qntx.org)** open-source project.',
      ),
    );
  }
  if (!trimmed.includes('Code is law. We write both.')) {
    findings.push(
      finding(
        'readme-style',
        path,
        'missing QuantX footer line: Code is law. We write both.',
      ),
    );
  }

  const licenseSection = headings.some(
    (heading) => heading.level === 2 && heading.text === 'License',
  );
  const licenseFile = hasRootLicenseFile(ctx);
  if (licenseSection && !licenseFile) {
    findings.push(
      finding(
        'readme-style',
        path,
        '## License section is present but no LICENSE* file exists at the repository root',
      ),
    );
  } else if (!licenseSection && licenseFile) {
    findings.push(
      finding(
        'readme-style',
        path,
        'a LICENSE* file exists at the repository root but the ## License section is absent',
      ),
    );
  }
  return findings;
}
