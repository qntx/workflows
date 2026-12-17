import type { CheckContext, Finding } from '../types';
import { finding, symlinkedConfig } from './util';

interface Heading {
  level: number;
  text: string;
  line: number;
  atx: boolean;
}

interface Fence {
  marker: string;
  length: number;
}

type HtmlBlock = { kind: 'until'; end: RegExp } | { kind: 'blank' };

const BLOCK_TAGS =
  'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul';

const BLOCK_TAG_START = new RegExp(`^</?(?:${BLOCK_TAGS})(?:\\s|>|/>|$)`, 'i');
const SCRIPT_TAG_START = /^<(script|pre|style|textarea)(?=\s|>|\/>|$)/i;
const SCRIPT_TAG_END = /<\/(?:script|pre|style|textarea)>/i;
const OPEN_TAG_ALONE =
  /^<[A-Za-z][A-Za-z0-9-]*(?:[ \t]+[A-Za-z_:][A-Za-z0-9_.:-]*(?:[ \t]*=[ \t]*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*[ \t]*\/?>[ \t]*$/;
const CLOSE_TAG_ALONE = /^<\/[A-Za-z][A-Za-z0-9-]*[ \t]*>[ \t]*$/;
const SETEXT_UNDERLINE = /^(=+|-+)[ \t]*$/;
const THEMATIC_BREAK = /^(?:\*[ \t]*){3,}$|^(?:_[ \t]*){3,}$|^(?:-[ \t]*){3,}$/;
const LIST_ITEM = /^(?:[-+*]|[0-9]{1,9}[.)])(?:[ \t]+|$)/;
const MARKDOWNLINT_SENTINEL = '<!-- markdownlint-disable MD033 MD041 -->';
const LEVEL_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six'];
const QUANTX_LINE =
  /^A \*\*\[QuantX\]\(https:\/\/qntx\.org\)\*\* (?:open-source )?project\.$/;
const LOGO_LINE =
  '<a href="https://qntx.org"><img alt="QuantX" width="369" src="https://raw.githubusercontent.com/qntx/.github/main/profile/qntx.svg" /></a>';

function footerBlock(variant: 'project' | 'open-source project'): string[] {
  return [
    '---',
    '',
    '<div align="center">',
    '',
    `A **[QuantX](https://qntx.org)** ${variant}.`,
    '',
    LOGO_LINE,
    '',
    'Code is law. We write both.',
    '',
    '</div>',
  ];
}

function lastContentEnd(lines: string[]): number {
  let end = lines.length;
  while (end > 0) {
    const line = (lines[end - 1] ?? '').trim();
    if (line === '') {
      end -= 1;
      continue;
    }
    if (line.endsWith('-->')) {
      let open = end - 1;
      while (open > 0 && !(lines[open] ?? '').includes('<!--')) {
        open -= 1;
      }
      if ((lines[open] ?? '').includes('<!--')) {
        end = open;
        continue;
      }
    }
    break;
  }
  return end;
}

function indentWidth(line: string): number {
  let column = 0;
  for (const char of line) {
    if (char === ' ') {
      column += 1;
    } else if (char === '\t') {
      column += 4 - (column % 4);
    } else {
      break;
    }
  }
  return column;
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

function htmlBlockStart(
  line: string,
  paragraphOpen: boolean,
): HtmlBlock | 'self' | null {
  if (!/^ {0,3}</.test(line)) {
    return null;
  }
  const rest = line.trimStart();
  if (rest.startsWith('<!--')) {
    return rest.includes('-->') ? 'self' : { kind: 'until', end: /-->/ };
  }
  if (rest.startsWith('<?')) {
    return rest.includes('?>') ? 'self' : { kind: 'until', end: /\?>/ };
  }
  if (rest.startsWith('<![CDATA[')) {
    return rest.includes(']]>') ? 'self' : { kind: 'until', end: /\]\]>/ };
  }
  if (/^<![A-Za-z]/.test(rest)) {
    return rest.includes('>') ? 'self' : { kind: 'until', end: />/ };
  }
  if (SCRIPT_TAG_START.test(rest)) {
    return SCRIPT_TAG_END.test(rest)
      ? 'self'
      : { kind: 'until', end: SCRIPT_TAG_END };
  }
  if (BLOCK_TAG_START.test(rest)) {
    return { kind: 'blank' };
  }
  if (
    !paragraphOpen &&
    (OPEN_TAG_ALONE.test(rest) || CLOSE_TAG_ALONE.test(rest))
  ) {
    return { kind: 'blank' };
  }
  return null;
}

function countRun(text: string, index: number, char: string): number {
  let end = index;
  while (text[end] === char) {
    end += 1;
  }
  return end - index;
}

function backtickClose(text: string, from: number, length: number): number {
  let index = from;
  while (index < text.length) {
    if (text[index] === '`') {
      const run = countRun(text, index, '`');
      if (run === length) {
        return index + run;
      }
      index += run;
    } else {
      index += 1;
    }
  }
  return -1;
}

function commentEnd(text: string, index: number): number {
  const rest = text.slice(index + 4);
  if (rest.startsWith('>')) {
    return index + 5;
  }
  if (rest.startsWith('->')) {
    return index + 6;
  }
  const close = rest.indexOf('-->');
  if (close === -1) {
    return -1;
  }
  const body = rest.slice(0, close);
  if (body.includes('--') || body.endsWith('-')) {
    return -1;
  }
  return index + 4 + close + 3;
}

function cleanInline(text: string): string {
  let out = '';
  let index = 0;
  while (index < text.length) {
    if (text[index] === '`') {
      const run = countRun(text, index, '`');
      const close = backtickClose(text, index + run, run);
      if (close === -1) {
        out += text.slice(index, index + run);
        index += run;
      } else {
        out += text.slice(index, close);
        index = close;
      }
      continue;
    }
    if (text.startsWith('<!--', index)) {
      const end = commentEnd(text, index);
      if (end === -1) {
        out += '<!--';
        index += 4;
      } else {
        out += '\n'.repeat(text.slice(index, end).split('\n').length - 1);
        index = end;
      }
      continue;
    }
    out += text[index];
    index += 1;
  }
  return out;
}

function parseHeading(line: string, lineNumber: number): Heading | null {
  const match = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$/.exec(line);
  const marks = match?.[1] ?? '';
  if (match === null || marks === '') {
    return null;
  }
  const text = cleanInline(
    (match[2] ?? '').replace(/[ \t]+#+[ \t]*$/, ''),
  ).trim();
  return { level: marks.length, text, line: lineNumber, atx: true };
}

function scanMarkdown(lines: string[]): {
  headings: Heading[];
  contentLines: string[];
} {
  const headings: Heading[] = [];
  const contentLines: string[] = [];
  let fence: Fence | null = null;
  let htmlBlock: HtmlBlock | null = null;
  let paragraph: string[] = [];
  let paragraphStart = 0;

  const flushParagraph = (): void => {
    for (const cleaned of cleanInline(paragraph.join('\n')).split('\n')) {
      contentLines.push(cleaned);
    }
    paragraph = [];
  };

  for (const [index, line] of lines.entries()) {
    if (fence !== null) {
      contentLines.push('');
      if (closingFence(line, fence)) {
        fence = null;
      }
      continue;
    }
    if (htmlBlock !== null) {
      contentLines.push('');
      if (
        htmlBlock.kind === 'blank'
          ? /^[ \t]*$/.test(line)
          : htmlBlock.end.test(line)
      ) {
        htmlBlock = null;
      }
      continue;
    }
    if (/^[ \t]*$/.test(line)) {
      flushParagraph();
      contentLines.push('');
      continue;
    }
    const indent = indentWidth(line);
    if (paragraph.length > 0 && indent <= 3) {
      const underline = SETEXT_UNDERLINE.exec(line.trimStart());
      if (underline !== null) {
        const text = cleanInline(paragraph.join('\n'))
          .split('\n')
          .map((part) => part.trim())
          .filter((part) => part !== '')
          .join(' ');
        contentLines.push(...paragraph.map(() => ''));
        paragraph = [];
        headings.push({
          level: underline[1]?.startsWith('=') ? 1 : 2,
          text,
          line: paragraphStart,
          atx: false,
        });
        contentLines.push('');
        continue;
      }
    }
    const heading = parseHeading(line, index + 1);
    if (heading !== null) {
      flushParagraph();
      contentLines.push(line);
      headings.push(heading);
      continue;
    }
    const opened = openingFence(line);
    if (opened !== null) {
      flushParagraph();
      contentLines.push('');
      fence = opened;
      continue;
    }
    const block = htmlBlockStart(line, paragraph.length > 0);
    if (block !== null) {
      flushParagraph();
      contentLines.push('');
      if (block !== 'self') {
        htmlBlock = block;
      }
      continue;
    }
    if (indent >= 4) {
      if (paragraph.length === 0) {
        contentLines.push('');
      } else {
        paragraph.push(line);
      }
      continue;
    }
    const body = line.trimStart();
    if (
      THEMATIC_BREAK.test(body) ||
      body.startsWith('>') ||
      LIST_ITEM.test(body)
    ) {
      flushParagraph();
      contentLines.push(line);
      continue;
    }
    if (paragraph.length === 0) {
      paragraphStart = index + 1;
    }
    paragraph.push(line);
  }
  flushParagraph();
  return { headings, contentLines };
}

function consumePrefixLine(
  line: string,
  inComment: boolean,
): { ok: boolean; inComment: boolean } {
  if (inComment) {
    return { ok: true, inComment: !line.includes('-->') };
  }
  if (line.trim() === '') {
    return { ok: true, inComment: false };
  }
  const startsComment =
    indentWidth(line) <= 3 && line.trimStart().startsWith('<!--');
  if (!startsComment) {
    return { ok: false, inComment: false };
  }
  return { ok: true, inComment: !line.includes('-->') };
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
  if ((lines[0] ?? '') !== MARKDOWNLINT_SENTINEL) {
    findings.push(
      finding(
        'readme-style',
        path,
        `the first line must be the markdownlint sentinel ${MARKDOWNLINT_SENTINEL}`,
      ),
    );
  }
  const firstHeading = headings[0];
  if (
    firstHeading === undefined ||
    firstHeading.level !== 1 ||
    !firstHeading.atx ||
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

  const title = headings.find((heading) => heading.level === 1 && heading.atx);
  if (title !== undefined && contentBeforeTitle(lines, title.line)) {
    findings.push(
      finding(
        'readme-style',
        path,
        'content precedes the # <name> title; only HTML comments may appear before it',
      ),
    );
  }
  if (
    title !== undefined &&
    ctx.repositoryName !== undefined &&
    ctx.repositoryName !== '' &&
    title.text !== ctx.repositoryName
  ) {
    findings.push(
      finding(
        'readme-style',
        path,
        `the # ${title.text} title does not match the repository name; the standard requires # ${ctx.repositoryName}`,
      ),
    );
  }

  for (const heading of headings) {
    if (heading === title) {
      continue;
    }
    if (heading.level === 1) {
      findings.push(
        finding(
          'readme-style',
          path,
          heading.atx
            ? `level-one heading # ${heading.text} is not allowed; the # <name> title is the only level-one heading`
            : `level-one section ${heading.text} (a setext heading) is not allowed; the # <name> title is the only level-one heading`,
        ),
      );
    } else if (heading.level >= 3) {
      findings.push(
        finding(
          'readme-style',
          path,
          `level-${LEVEL_WORDS[heading.level] ?? heading.level} section ${'#'.repeat(heading.level)} ${heading.text} is not allowed; the house style permits no headings below level two`,
        ),
      );
    }
  }

  const levelTwo = headings.filter((heading) => heading.level === 2);
  let atxLicense = false;
  let licenseSection = false;
  for (const heading of levelTwo) {
    if (heading.text !== 'License') {
      findings.push(
        finding(
          'readme-style',
          path,
          heading.atx
            ? `level-two section ## ${heading.text} is not allowed; only ## License may appear`
            : `level-two section ${heading.text} (a setext heading) is not allowed; only ## License may appear`,
        ),
      );
    } else if (heading.atx) {
      atxLicense = true;
      licenseSection = true;
    } else {
      licenseSection = true;
      findings.push(
        finding(
          'readme-style',
          path,
          'the License section uses a setext heading; the standard requires the ATX heading ## License',
        ),
      );
    }
  }

  const trimmed = scanned.contentLines.map((line) => line.trim());
  const quantxLine = trimmed.find((line) => QUANTX_LINE.test(line));
  if (quantxLine === undefined) {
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

  const visibility = ctx.repositoryVisibility;
  const variant = visibility === 'private' ? 'project' : 'open-source project';
  const expectedLine = `A **[QuantX](https://qntx.org)** ${variant}.`;
  if (
    quantxLine !== undefined &&
    visibility !== undefined &&
    quantxLine !== expectedLine
  ) {
    findings.push(
      finding(
        'readme-style',
        path,
        `the QuantX footer line must read ${expectedLine} in a ${visibility} repository`,
      ),
    );
  }

  const end = lastContentEnd(lines);
  const footer = footerBlock(variant);
  const tail = lines.slice(Math.max(0, end - footer.length), end);
  const footerMatches =
    tail.length === footer.length &&
    footer.every((expected, index) =>
      index === 4
        ? QUANTX_LINE.test((tail[index] ?? '').trim())
        : (tail[index] ?? '') === expected,
    );
  if (!footerMatches) {
    findings.push(
      finding(
        'readme-style',
        path,
        'the QuantX footer must be the exact block --- / <div align="center"> / the A **[QuantX](https://qntx.org)** project. line / the qntx.svg logo link / Code is law. We write both. / </div> as the last content of the file; only blank space and HTML comments may follow it',
      ),
    );
  }

  const licenseFile = hasRootLicenseFile(ctx);
  if (licenseSection && !licenseFile) {
    findings.push(
      finding(
        'readme-style',
        path,
        atxLicense
          ? '## License section is present but no LICENSE* file exists at the repository root'
          : 'a License section (a setext heading) is present but no LICENSE* file exists at the repository root',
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
