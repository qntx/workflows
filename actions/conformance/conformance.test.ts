import { describe, expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadVersions } from './lib/data';
import { runConformance } from './lib/run';
import { annotation } from './lib/report';
import {
  CHECK_IDS,
  type Languages,
  type LicensePolicy,
  type ReleaseKind,
} from './lib/types';

const actionDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(actionDir, '../..');
const fixturesRoot = path.join(repoRoot, 'fixtures/conformance');

interface FixtureMeta {
  base: 'rust' | 'typescript';
  remove?: string[];
  untrack?: string[];
  symlinks?: Array<{ path: string; target: 'outside' }>;
  expect?: Array<{ path: string; message: string }>;
  args?: {
    exceptions?: string;
    today?: string;
  };
}

function copyContents(source: string, target: string): void {
  cpSync(source, target, { recursive: true });
}

function git(root: string, args: string[]): void {
  execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' });
}

function prepareFixture(check?: string): {
  root: string;
  meta?: FixtureMeta;
  cleanup: () => void;
} {
  const root = mkdtempSync(path.join(os.tmpdir(), 'conformance-fixture-'));
  const outside = mkdtempSync(path.join(os.tmpdir(), 'conformance-outside-'));
  const cleanup = (): void => {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  };
  try {
    let meta: FixtureMeta | undefined;
    let base: string;
    if (check === undefined) {
      base = path.join(fixturesRoot, 'rust');
    } else {
      meta = JSON.parse(
        readFileSync(
          path.join(fixturesRoot, 'fail', check, 'fixture.json'),
          'utf8',
        ),
      ) as FixtureMeta;
      base = path.join(fixturesRoot, meta.base);
    }
    copyContents(base, root);
    if (check !== undefined && meta !== undefined) {
      const overlay = path.join(fixturesRoot, 'fail', check);
      for (const entry of readdirSync(overlay, { withFileTypes: true })) {
        if (entry.name !== 'fixture.json') {
          cpSync(path.join(overlay, entry.name), path.join(root, entry.name), {
            recursive: true,
          });
        }
      }
      for (const file of meta.remove ?? []) {
        rmSync(path.join(root, file), { recursive: true, force: true });
      }
      for (const link of meta.symlinks ?? []) {
        if (link.target !== 'outside') {
          throw new Error(`unsupported fixture symlink target ${link.target}`);
        }
        const sentinel = path.join(outside, 'sentinel');
        writeFileSync(sentinel, 'OUTSIDE_SECRET_42\n');
        const linkPath = path.join(root, link.path);
        rmSync(linkPath, { recursive: true, force: true });
        mkdirSync(path.dirname(linkPath), { recursive: true });
        symlinkSync(sentinel, linkPath);
      }
    }
    git(root, ['init', '-q']);
    git(root, ['add', '-A']);
    for (const file of meta?.untrack ?? []) {
      git(root, ['rm', '--cached', '-q', '--', file]);
    }
    return { root, meta, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

function prepareBase(base: 'rust' | 'typescript'): {
  root: string;
  cleanup: () => void;
} {
  const root = mkdtempSync(path.join(os.tmpdir(), `conformance-${base}-`));
  const cleanup = (): void => rmSync(root, { recursive: true, force: true });
  copyContents(path.join(fixturesRoot, base), root);
  git(root, ['init', '-q']);
  git(root, ['add', '-A']);
  return { root, cleanup };
}

function optionsFor(root: string, base: 'rust' | 'typescript') {
  return {
    root,
    languages: (base === 'rust' ? 'rust' : 'typescript') as Languages,
    releaseKinds: ['none'] as ReleaseKind[],
    licensePolicy: (base === 'rust' ? 'rust-dual' : 'ts-mit') as LicensePolicy,
    strictness: 'report' as const,
    today: '2026-12-16',
  };
}

describe('conformant fixtures', () => {
  for (const base of ['rust', 'typescript'] as const) {
    test(`${base} has zero findings`, () => {
      const fixture = prepareBase(base);
      try {
        const result = runConformance(optionsFor(fixture.root, base));
        expect(result.findings).toEqual([]);
        expect(result.excepted).toEqual([]);
      } finally {
        fixture.cleanup();
      }
    });
  }
});

describe('failing fixtures isolate every check', () => {
  const dirs = readdirSync(path.join(fixturesRoot, 'fail'), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  test('all check ids have a fixture', () => {
    expect(dirs).toEqual([...CHECK_IDS].sort());
  });
  for (const check of dirs) {
    test(check, () => {
      const fixture = prepareFixture(check);
      try {
        const meta = fixture.meta;
        if (meta === undefined) {
          throw new Error('missing fixture metadata');
        }
        const result = runConformance({
          ...optionsFor(fixture.root, meta.base),
          exceptions: meta.args?.exceptions,
          today: meta.args?.today ?? '2026-12-16',
        });
        const all = [...result.findings, ...result.excepted];
        expect(result.findings.length).toBeGreaterThan(0);
        expect(all.length).toBeGreaterThan(0);
        expect([...new Set<string>(all.map((item) => item.check))]).toEqual([
          check,
        ]);
        for (const expected of meta.expect ?? []) {
          expect(
            all.some(
              (item) =>
                item.path === expected.path &&
                item.message.includes(expected.message),
            ),
          ).toBe(true);
        }
        expect(meta.expect?.length ?? 0).toBeGreaterThan(0);
      } finally {
        fixture.cleanup();
      }
    });
  }
});

describe('readme-style house rules', () => {
  function readmeMessages(root: string, base: 'rust' | 'typescript'): string[] {
    return runConformance(optionsFor(root, base))
      .findings.filter((item) => item.check === 'readme-style')
      .map((item) => item.message);
  }

  for (const base of ['rust', 'typescript'] as const) {
    test(`accepts the clean ${base} README footer variant`, () => {
      const fixture = prepareBase(base);
      try {
        expect(readmeMessages(fixture.root, base)).toEqual([]);
      } finally {
        fixture.cleanup();
      }
    });
  }

  test('reports a missing footer', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8')
        .replace(
          'A **[QuantX](https://qntx.org)** open-source project.\n\n',
          '',
        )
        .replace('Code is law. We write both.\n', '');
      writeFileSync(readmePath, text);
      const messages = readmeMessages(fixture.root, 'typescript');
      expect(
        messages.some((message) =>
          message.includes('missing QuantX footer line: A **[QuantX]'),
        ),
      ).toBe(true);
      expect(messages).toContain(
        'missing QuantX footer line: Code is law. We write both.',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('does not count footer lines inside fenced code', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8')
        .replace(
          'A **[QuantX](https://qntx.org)** open-source project.\n\n',
          '',
        )
        .replace('Code is law. We write both.\n', '');
      writeFileSync(
        readmePath,
        `${text}\n\`\`\`markdown\nA **[QuantX](https://qntx.org)** open-source project.\nCode is law. We write both.\n\`\`\`\n`,
      );
      const messages = readmeMessages(fixture.root, 'typescript');
      expect(
        messages.some((message) =>
          message.includes('missing QuantX footer line: A **[QuantX]'),
        ),
      ).toBe(true);
      expect(messages).toContain(
        'missing QuantX footer line: Code is law. We write both.',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports an extra level-two section', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '## License',
        '## Usage\n\nUsage details belong in docs.\n\n## License',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'level-two section ## Usage is not allowed; only ## License may appear',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a License section without a root license file', () => {
    const fixture = prepareBase('typescript');
    try {
      git(fixture.root, ['rm', '--cached', '-q', '--', 'LICENSE']);
      rmSync(path.join(fixture.root, 'LICENSE'), { force: true });
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        '## License section is present but no LICENSE* file exists at the repository root',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a root license file without a License section', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8');
      const start = text.indexOf('## License');
      const end = text.indexOf('---', start);
      writeFileSync(readmePath, `${text.slice(0, start)}${text.slice(end)}`);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'a LICENSE* file exists at the repository root but the ## License section is absent',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('accepts no License section when no root license file exists', () => {
    const fixture = prepareBase('typescript');
    try {
      git(fixture.root, ['rm', '--cached', '-q', '--', 'LICENSE']);
      rmSync(path.join(fixture.root, 'LICENSE'), { force: true });
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8');
      const start = text.indexOf('## License');
      const end = text.indexOf('---', start);
      writeFileSync(readmePath, `${text.slice(0, start)}${text.slice(end)}`);
      expect(readmeMessages(fixture.root, 'typescript')).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a missing README', () => {
    const fixture = prepareBase('typescript');
    try {
      rmSync(path.join(fixture.root, 'README.md'));
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'README.md is missing at the repository root',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports content before the title', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8');
      writeFileSync(
        readmePath,
        `This paragraph precedes the title.\n\n${text}`,
      );
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'content precedes the # <name> title; only HTML comments may appear before it',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a first heading that is not the level-one title', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '# fixture-conformance-typescript',
        '## fixture-conformance-typescript',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'first heading must be the level-one # <name> title',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('ignores headings inside comments and fenced code', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8');
      writeFileSync(
        readmePath,
        text
          .replace(
            '# fixture-conformance-typescript',
            '<!--\n## Usage\n-->\n\n# fixture-conformance-typescript',
          )
          .replace('## License', '```markdown\n## Usage\n```\n\n## License'),
      );
      expect(readmeMessages(fixture.root, 'typescript')).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a setext level-two section', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '## License',
        'Usage\n-----\n\n## License',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'level-two section Usage (a setext heading) is not allowed; only ## License may appear',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a setext License section as non-ATX, not absent', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '## License',
        'License\n-------',
      );
      writeFileSync(readmePath, text);
      const messages = readmeMessages(fixture.root, 'typescript');
      expect(messages).toEqual([
        'the License section uses a setext heading; the standard requires the ATX heading ## License',
      ]);
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a setext License section without a root license file', () => {
    const fixture = prepareBase('typescript');
    try {
      git(fixture.root, ['rm', '--cached', '-q', '--', 'LICENSE']);
      rmSync(path.join(fixture.root, 'LICENSE'), { force: true });
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '## License',
        'License\n-------',
      );
      writeFileSync(readmePath, text);
      const messages = readmeMessages(fixture.root, 'typescript');
      expect(messages).toContain(
        'a License section (a setext heading) is present but no LICENSE* file exists at the repository root',
      );
      expect(messages).toContain(
        'the License section uses a setext heading; the standard requires the ATX heading ## License',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a setext level-one title as not the # <name> title', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '# fixture-conformance-typescript',
        'fixture-conformance-typescript\n==================================',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'first heading must be the level-one # <name> title',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('ignores a heading inside an HTML block', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8');
      writeFileSync(
        readmePath,
        text.replace('## License', '<div>\n## Usage\n</div>\n\n## License'),
      );
      expect(readmeMessages(fixture.root, 'typescript')).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a License section hidden inside an HTML block', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '## License',
        '<div>\n## License\n',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'a LICENSE* file exists at the repository root but the ## License section is absent',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('does not mask content after a mid-line unterminated comment', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '## License',
        'A paragraph <!-- unterminated\n\n## License',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  test('masks content inside an unterminated line-start comment block', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '## License',
        '<!--\n## License',
      );
      writeFileSync(readmePath, text);
      const messages = readmeMessages(fixture.root, 'typescript');
      expect(messages).toContain(
        'a LICENSE* file exists at the repository root but the ## License section is absent',
      );
      expect(messages).toContain(
        'missing QuantX footer line: Code is law. We write both.',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('accepts a complete inline comment in heading text', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '## License',
        '## License <!-- vale -->',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  test('counts content after an inline comment closes on a later line', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        'A **[QuantX](https://qntx.org)** open-source project.',
        'text <!-- note\n--> A **[QuantX](https://qntx.org)** open-source project.',
      );
      writeFileSync(readmePath, text);
      const messages = readmeMessages(fixture.root, 'typescript');
      expect(
        messages.some((message) =>
          message.includes('missing QuantX footer line'),
        ),
      ).toBe(false);
      expect(
        messages.some((message) =>
          message.includes('the QuantX footer must be the exact block'),
        ),
      ).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a trailing inline comment on the footer line', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        'A **[QuantX](https://qntx.org)** open-source project.',
        'A **[QuantX](https://qntx.org)** open-source project. <!-- note -->',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'the QuantX footer must be the exact block --- / <div align="center"> / the A **[QuantX](https://qntx.org)** project. line / the qntx.svg logo link / Code is law. We write both. / </div> as the last content of the file; only blank space and HTML comments may follow it',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a missing markdownlint sentinel', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '<!-- markdownlint-disable MD033 MD041 -->\n\n',
        '',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'the first line must be the markdownlint sentinel <!-- markdownlint-disable MD033 MD041 -->',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a sentinel that is not the first line', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '<!-- markdownlint-disable MD033 MD041 -->\n\n',
        '',
      );
      writeFileSync(
        readmePath,
        `${text}\n<!-- markdownlint-disable MD033 MD041 -->\n`,
      );
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'the first line must be the markdownlint sentinel <!-- markdownlint-disable MD033 MD041 -->',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a level-three section', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '## License',
        '### Install\n\nInstall details belong in docs.\n\n## License',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'level-three section ### Install is not allowed; the house style permits no headings below level two',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports an additional level-one heading', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '## License',
        '# Another title\n\n## License',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'level-one heading # Another title is not allowed; the # <name> title is the only level-one heading',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports an additional setext level-one heading', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '## License',
        'Another title\n=============\n\n## License',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'level-one section Another title (a setext heading) is not allowed; the # <name> title is the only level-one heading',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a title that does not match the repository name', () => {
    const fixture = prepareBase('typescript');
    try {
      const messages = runConformance({
        ...optionsFor(fixture.root, 'typescript'),
        repositoryName: 'some-other-repo',
      })
        .findings.filter((item) => item.check === 'readme-style')
        .map((item) => item.message);
      expect(messages).toContain(
        'the # fixture-conformance-typescript title does not match the repository name; the standard requires # some-other-repo',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('accepts a title matching the repository name', () => {
    const fixture = prepareBase('typescript');
    try {
      const messages = runConformance({
        ...optionsFor(fixture.root, 'typescript'),
        repositoryName: 'fixture-conformance-typescript',
      })
        .findings.filter((item) => item.check === 'readme-style')
        .map((item) => item.message);
      expect(messages).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a footer missing the <div align="center"> line', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '<div align="center">\n\n',
        '',
      );
      writeFileSync(readmePath, text);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'the QuantX footer must be the exact block --- / <div align="center"> / the A **[QuantX](https://qntx.org)** project. line / the qntx.svg logo link / Code is law. We write both. / </div> as the last content of the file; only blank space and HTML comments may follow it',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports a footer missing the logo link line', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8').replace(
        '<a href="https://qntx.org"><img alt="QuantX" width="369" src="https://raw.githubusercontent.com/qntx/.github/main/profile/qntx.svg" /></a>\n\n',
        '',
      );
      writeFileSync(readmePath, text);
      const messages = readmeMessages(fixture.root, 'typescript');
      expect(
        messages.some((message) =>
          message.includes('the QuantX footer must be the exact block'),
        ),
      ).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });

  test('reports content after the footer', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8');
      writeFileSync(readmePath, `${text}\nSome trailing paragraph.\n`);
      expect(readmeMessages(fixture.root, 'typescript')).toContain(
        'the QuantX footer must be the exact block --- / <div align="center"> / the A **[QuantX](https://qntx.org)** project. line / the qntx.svg logo link / Code is law. We write both. / </div> as the last content of the file; only blank space and HTML comments may follow it',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('accepts trailing HTML comments after the footer', () => {
    const fixture = prepareBase('typescript');
    try {
      const readmePath = path.join(fixture.root, 'README.md');
      const text = readFileSync(readmePath, 'utf8');
      writeFileSync(
        readmePath,
        `${text}\n<!-- vale Std.Usage.FirstPersonPlural = YES -->\n`,
      );
      expect(readmeMessages(fixture.root, 'typescript')).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  test('reports the public footer variant in a private repository', () => {
    const fixture = prepareBase('typescript');
    try {
      const messages = runConformance({
        ...optionsFor(fixture.root, 'typescript'),
        repositoryVisibility: 'private',
      })
        .findings.filter((item) => item.check === 'readme-style')
        .map((item) => item.message);
      expect(messages).toContain(
        'the QuantX footer line must read A **[QuantX](https://qntx.org)** project. in a private repository',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('reports the private footer variant in a public repository', () => {
    const fixture = prepareBase('rust');
    try {
      const messages = runConformance({
        ...optionsFor(fixture.root, 'rust'),
        repositoryVisibility: 'public',
      })
        .findings.filter((item) => item.check === 'readme-style')
        .map((item) => item.message);
      expect(messages).toContain(
        'the QuantX footer line must read A **[QuantX](https://qntx.org)** open-source project. in a public repository',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('accepts the matching footer variant for each visibility', () => {
    for (const [base, visibility] of [
      ['typescript', 'public'],
      ['rust', 'private'],
    ] as const) {
      const fixture = prepareBase(base);
      try {
        const messages = runConformance({
          ...optionsFor(fixture.root, base),
          repositoryVisibility: visibility,
        })
          .findings.filter((item) => item.check === 'readme-style')
          .map((item) => item.message);
        expect(messages).toEqual([]);
      } finally {
        fixture.cleanup();
      }
    }
  });
});

function cli(args: string[], cwd = actionDir) {
  return spawnSync(process.execPath, ['conformance.ts', ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_WORKSPACE: undefined,
      GITHUB_STEP_SUMMARY: undefined,
    },
  });
}

describe('CLI strictness and usage exits', () => {
  test('report exits zero with findings', () => {
    const fixture = prepareFixture('pinned-uses');
    try {
      const result = cli([
        '--root',
        fixture.root,
        '--languages',
        'rust',
        '--release-kinds',
        'none',
        '--license-policy',
        'rust-dual',
        '--strictness',
        'report',
      ]);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain(
        '::warning file=.github/workflows/ci.yml',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('enforce exits one with findings', () => {
    const fixture = prepareFixture('pinned-uses');
    try {
      const result = cli([
        '--root',
        fixture.root,
        '--languages',
        'rust',
        '--release-kinds',
        'none',
        '--license-policy',
        'rust-dual',
        '--strictness',
        'enforce',
      ]);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('::error file=.github/workflows/ci.yml');
    } finally {
      fixture.cleanup();
    }
  });

  test('enforce exits zero on a conformant repository', () => {
    const fixture = prepareBase('rust');
    try {
      const result = cli([
        '--root',
        fixture.root,
        '--languages',
        'rust',
        '--release-kinds',
        'none',
        '--license-policy',
        'rust-dual',
        '--strictness',
        'enforce',
      ]);
      expect(result.status).toBe(0);
    } finally {
      fixture.cleanup();
    }
  });

  test('an exceptions path outside the root exits two', () => {
    const result = cli([
      '--root',
      '.',
      '--languages',
      'none',
      '--release-kinds',
      'none',
      '--license-policy',
      'ts-mit',
      '--strictness',
      'report',
      '--exceptions',
      '../exceptions.yml',
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(
      '--exceptions must be a path relative to --root',
    );
  });

  test('bad languages exits two', () => {
    const result = cli([
      '--root',
      '.',
      '--languages',
      'bad',
      '--release-kinds',
      'none',
      '--license-policy',
      'ts-mit',
      '--strictness',
      'report',
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('::error::');
  });
});

describe('release-kinds parsing', () => {
  function releaseKindsCli(kinds: string, root: string, extra: string[] = []) {
    return cli([
      '--root',
      root,
      '--languages',
      'rust',
      '--release-kinds',
      kinds,
      '--license-policy',
      'rust-dual',
      '--strictness',
      'report',
      ...extra,
    ]);
  }

  for (const kind of [
    'none',
    'npm',
    'pypi',
    'crates',
    'binary',
    'container',
    'application',
  ]) {
    test(`accepts ${kind}`, () => {
      const fixture = prepareBase('rust');
      try {
        const result = releaseKindsCli(kind, fixture.root);
        expect(result.status).toBe(0);
        expect(result.stdout).toContain(`- release-kinds: ${kind}`);
      } finally {
        fixture.cleanup();
      }
    });
  }

  test('accepts npm,crates and records both kinds as structured data', () => {
    const fixture = prepareBase('rust');
    const out = mkdtempSync(path.join(os.tmpdir(), 'conformance-report-'));
    try {
      const result = releaseKindsCli('npm,crates', fixture.root, [
        '--out',
        out,
      ]);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('- release-kinds: npm, crates');
      const report = JSON.parse(
        readFileSync(path.join(out, 'report.json'), 'utf8'),
      ) as { inputs: { 'release-kinds': string[] } };
      expect(report.inputs['release-kinds']).toEqual(['npm', 'crates']);
    } finally {
      fixture.cleanup();
      rmSync(out, { recursive: true, force: true });
    }
  });

  test('runConformance carries the parsed set in options and JSON', () => {
    const fixture = prepareBase('rust');
    try {
      const result = runConformance({
        ...optionsFor(fixture.root, 'rust'),
        releaseKinds: ['npm', 'crates'],
      });
      expect(result.options.releaseKinds).toEqual(['npm', 'crates']);
      const report = JSON.parse(result.json) as {
        inputs: { 'release-kinds': string[] };
      };
      expect(report.inputs['release-kinds']).toEqual(['npm', 'crates']);
    } finally {
      fixture.cleanup();
    }
  });

  for (const value of [
    'rust',
    'cargo',
    'NPM',
    'Npm',
    'npm ,crates',
    'npm, crates',
    ' npm',
    'npm ',
    'npm,npm',
    'none,none',
    'none,npm',
    'npm,none',
    '',
    'npm,',
    ',npm',
    'npm,,crates',
  ]) {
    test(`rejects ${JSON.stringify(value)}`, () => {
      const result = releaseKindsCli(value, '.');
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('::error::');
    });
  }

  test('a missing --release-kinds value exits two', () => {
    const result = cli([
      '--root',
      '.',
      '--languages',
      'rust',
      '--license-policy',
      'rust-dual',
      '--strictness',
      'report',
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('::error::');
  });

  test('the removed scalar --release-kind option exits two', () => {
    const result = cli([
      '--root',
      '.',
      '--languages',
      'rust',
      '--release-kind',
      'npm',
      '--license-policy',
      'rust-dual',
      '--strictness',
      'report',
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('::error::');
  });
});

describe('exceptions, catalog resolution, annotations, and inventory fallback', () => {
  test('an unexpired exception marks a finding excepted and enforce passes', () => {
    const fixture = prepareFixture('pinned-uses');
    try {
      writeFileSync(
        path.join(fixture.root, 'conformance-exceptions.yml'),
        `exceptions:\n  - check: pinned-uses\n    path: .github/workflows/ci.yml\n    reason: Test coverage for exception semantics.\n    expires: "2027-06-14"\n`,
      );
      const result = runConformance({
        ...optionsFor(fixture.root, 'rust'),
        strictness: 'enforce',
        exceptions: 'conformance-exceptions.yml',
      });
      expect(result.findings).toEqual([]);
      expect(result.excepted).toHaveLength(1);
      expect(result.excepted[0]?.check).toBe('pinned-uses');
      expect(result.exitCode).toBe(0);
    } finally {
      fixture.cleanup();
    }
  });

  test('catalog: dependency versions resolve against the root catalog', () => {
    const fixture = prepareBase('typescript');
    try {
      const packagePath = path.join(fixture.root, 'package.json');
      const pkg = JSON.parse(readFileSync(packagePath, 'utf8')) as {
        catalog?: Record<string, string>;
        devDependencies: Record<string, string>;
      };
      pkg.catalog = { typescript: loadVersions().packages.typescript };
      pkg.devDependencies.typescript = 'catalog:';
      writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`);
      const result = runConformance(optionsFor(fixture.root, 'typescript'));
      expect(
        result.findings.filter((item) => item.check === 'typescript-packages'),
      ).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  test('pinned-uses exempts same-repository refs and requires full versions on every SHA pin', () => {
    const fixture = prepareBase('rust');
    try {
      writeFileSync(
        path.join(fixture.root, '.github/workflows/ci.yml'),
        [
          'name: CI',
          'on: push',
          'permissions:',
          '  contents: read',
          'jobs:',
          '  docs:',
          '    uses: qntx/workflows/.github/workflows/ci-docs.yml@5af920a6b0e5d8e4c1f2a3b4c5d6e7f8a9b0c1d2 # v3',
          '  local:',
          '    uses: $/.github/workflows/local.yml',
          '  ci:',
          '    runs-on: ubuntu-latest',
          '    steps:',
          '      - uses: ./actions/local',
          '      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7',
          '      - uses: docker://alpine:3',
          '',
        ].join('\n'),
      );
      const messages = runConformance(optionsFor(fixture.root, 'rust'))
        .findings.filter((item) => item.check === 'pinned-uses')
        .map((item) => item.message);
      expect(messages).toHaveLength(3);
      expect(
        messages.some(
          (message) =>
            message.includes('actions/checkout@3d3c42e5') &&
            message.includes('must carry a full vX.Y.Z version comment'),
        ),
      ).toBe(true);
      expect(
        messages.some((message) =>
          message.includes('must carry a full vX.Y.Z version comment'),
        ),
      ).toBe(true);
      expect(
        messages.some((message) => message.includes('docker://alpine:3')),
      ).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });

  test('dependabot findings point at the uncovered manifest', () => {
    const fixture = prepareBase('rust');
    try {
      mkdirSync(path.join(fixture.root, 'fuzz'));
      writeFileSync(
        path.join(fixture.root, 'fuzz/Cargo.lock'),
        'version = 4\n',
      );
      git(fixture.root, ['add', '-A']);
      const findings = runConformance(
        optionsFor(fixture.root, 'rust'),
      ).findings;
      expect(findings).toEqual([
        {
          check: 'dependabot',
          path: 'fuzz/Cargo.lock',
          message: '.github/dependabot.yml has no cargo entry covering /fuzz',
        },
      ]);
    } finally {
      fixture.cleanup();
    }
  });

  test('annotations escape workflow command data and properties', () => {
    const line = annotation(
      {
        check: 'pinned-uses',
        path: 'a,b:c%.yml',
        message: 'first line\nsecond line\r100%',
      },
      'enforce',
    );
    expect(line).toBe(
      '::error file=a%2Cb%3Ac%25.yml,title=conformance/pinned-uses::first line%0Asecond line%0D100%25',
    );
  });

  test('non-git directories use the working-tree fallback', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'conformance-nongit-'));
    try {
      copyContents(path.join(fixturesRoot, 'typescript'), root);
      const result = runConformance(optionsFor(root, 'typescript'));
      expect(result.notGit).toBe(true);
      expect(result.markdown).toContain(
        'not a git repository; committed-state checks use the working tree',
      );
      expect(result.findings).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('unparsable workflow YAML is a pinned-uses finding, not a crash', () => {
    const fixture = prepareBase('rust');
    try {
      writeFileSync(
        path.join(fixture.root, '.github/workflows/ci.yml'),
        'jobs: [broken\n',
      );
      const result = runConformance(optionsFor(fixture.root, 'rust'));
      expect(
        result.findings.some(
          (item) =>
            item.check === 'pinned-uses' &&
            item.message.includes('YAML parse error'),
        ),
      ).toBe(true);
    } finally {
      fixture.cleanup();
    }
  });

  test('--out writes markdown and JSON reports', () => {
    const fixture = prepareBase('rust');
    const out = mkdtempSync(path.join(os.tmpdir(), 'conformance-report-'));
    try {
      const result = cli([
        '--root',
        fixture.root,
        '--languages',
        'rust',
        '--release-kinds',
        'none',
        '--license-policy',
        'rust-dual',
        '--strictness',
        'report',
        '--out',
        out,
      ]);
      expect(result.status).toBe(0);
      expect(existsSync(path.join(out, 'report.md'))).toBe(true);
      expect(existsSync(path.join(out, 'report.json'))).toBe(true);
    } finally {
      fixture.cleanup();
      rmSync(out, { recursive: true, force: true });
    }
  });
});

describe('symlink safety', () => {
  for (const useGit of [true, false]) {
    const mode = useGit ? 'git' : 'non-git walk';

    function prepareMode(base: 'rust' | 'typescript'): {
      root: string;
      cleanup: () => void;
    } {
      if (useGit) {
        return prepareBase(base);
      }
      const root = mkdtempSync(
        path.join(os.tmpdir(), `conformance-${base}-walk-`),
      );
      copyContents(path.join(fixturesRoot, base), root);
      return {
        root,
        cleanup: () => rmSync(root, { recursive: true, force: true }),
      };
    }

    function outsideSecret(): { dir: string; file: string } {
      const dir = mkdtempSync(path.join(os.tmpdir(), 'conformance-secret-'));
      const file = path.join(dir, 'secret');
      writeFileSync(file, 'OUTSIDE_SECRET_42\n');
      return { dir, file };
    }

    function expectNoLeak(
      result: ReturnType<typeof runConformance>,
      outside: string,
    ): void {
      const serialized = [
        result.markdown,
        result.json,
        ...result.annotations,
      ].join('\n');
      expect(serialized).not.toContain('OUTSIDE_SECRET_42');
      expect(serialized).not.toContain(outside);
    }

    test(`${mode}: outside-root .node-version symlink is reported and never read`, () => {
      const fixture = prepareMode('typescript');
      const outside = outsideSecret();
      try {
        rmSync(path.join(fixture.root, '.node-version'), { force: true });
        symlinkSync(outside.file, path.join(fixture.root, '.node-version'));
        if (useGit) {
          git(fixture.root, ['add', '-A']);
        }
        const result = runConformance(optionsFor(fixture.root, 'typescript'));
        expect(
          result.findings.some(
            (item) =>
              item.check === 'symlinks' &&
              item.path === '.node-version' &&
              item.message.includes(
                'symlink resolves outside the repository root; not followed',
              ),
          ),
        ).toBe(true);
        expect(
          result.findings.some(
            (item) =>
              item.check === 'version-files' &&
              item.path === '.node-version' &&
              item.message.includes(
                'is a symlink; configuration is not read through symlinks',
              ),
          ),
        ).toBe(true);
        expectNoLeak(result, outside.dir);
      } finally {
        fixture.cleanup();
        rmSync(outside.dir, { recursive: true, force: true });
      }
    });

    test(`${mode}: outside-root rustfmt.toml symlink is reported and never read`, () => {
      const fixture = prepareMode('rust');
      const outside = outsideSecret();
      try {
        rmSync(path.join(fixture.root, 'rustfmt.toml'), { force: true });
        symlinkSync(outside.file, path.join(fixture.root, 'rustfmt.toml'));
        if (useGit) {
          git(fixture.root, ['add', '-A']);
        }
        const result = runConformance(optionsFor(fixture.root, 'rust'));
        expect(
          result.findings.some(
            (item) =>
              item.check === 'symlinks' &&
              item.path === 'rustfmt.toml' &&
              item.message.includes(
                'symlink resolves outside the repository root; not followed',
              ),
          ),
        ).toBe(true);
        expect(
          result.findings.some(
            (item) =>
              item.check === 'rustfmt' &&
              item.path === 'rustfmt.toml' &&
              item.message.includes(
                'is a symlink; configuration is not read through symlinks',
              ),
          ),
        ).toBe(true);
        expectNoLeak(result, outside.dir);
      } finally {
        fixture.cleanup();
        rmSync(outside.dir, { recursive: true, force: true });
      }
    });

    test(`${mode}: inside-root file symlink produces no symlinks finding`, () => {
      const fixture = prepareMode('typescript');
      try {
        writeFileSync(
          path.join(fixture.root, 'node-version-target'),
          '0.0.0\n',
        );
        rmSync(path.join(fixture.root, '.node-version'), { force: true });
        symlinkSync(
          'node-version-target',
          path.join(fixture.root, '.node-version'),
        );
        if (useGit) {
          git(fixture.root, ['add', '-A']);
        }
        const result = runConformance(optionsFor(fixture.root, 'typescript'));
        expect(
          result.findings.some(
            (item) =>
              item.check === 'symlinks' && item.path === '.node-version',
          ),
        ).toBe(false);
        expect(
          result.findings.some(
            (item) =>
              item.check === 'version-files' &&
              item.path === '.node-version' &&
              item.message.includes(
                'is a symlink; configuration is not read through symlinks',
              ),
          ),
        ).toBe(true);
        expect(
          result.findings.some((item) => item.message.includes('0.0.0')),
        ).toBe(false);
      } finally {
        fixture.cleanup();
      }
    });

    test(`${mode}: outside-root symlinked workflow directory is not descended`, () => {
      const fixture = prepareMode('rust');
      const outside = mkdtempSync(path.join(os.tmpdir(), 'conformance-outwf-'));
      try {
        writeFileSync(
          path.join(outside, 'ci.yml'),
          'OUTSIDE_SECRET_42: [broken\n',
        );
        rmSync(path.join(fixture.root, '.github/workflows'), {
          recursive: true,
          force: true,
        });
        symlinkSync(outside, path.join(fixture.root, '.github/workflows'));
        if (useGit) {
          git(fixture.root, ['add', '-A']);
        }
        const result = runConformance(optionsFor(fixture.root, 'rust'));
        expect(
          result.findings.some(
            (item) =>
              item.check === 'symlinks' &&
              item.path === '.github/workflows' &&
              item.message.includes(
                'symlink resolves outside the repository root; not followed',
              ),
          ),
        ).toBe(true);
        expect(
          result.findings.some((item) => item.check === 'pinned-uses'),
        ).toBe(false);
        expectNoLeak(result, outside);
      } finally {
        fixture.cleanup();
        rmSync(outside, { recursive: true, force: true });
      }
    });

    test(`${mode}: inside-root symlinked workflow directory produces no symlinks finding`, () => {
      const fixture = prepareMode('rust');
      try {
        mkdirSync(path.join(fixture.root, 'workflow-target'));
        writeFileSync(
          path.join(fixture.root, 'workflow-target/ci.yml'),
          'jobs: [broken\n',
        );
        rmSync(path.join(fixture.root, '.github/workflows'), {
          recursive: true,
          force: true,
        });
        symlinkSync(
          '../workflow-target',
          path.join(fixture.root, '.github/workflows'),
        );
        if (useGit) {
          git(fixture.root, ['add', '-A']);
        }
        const result = runConformance(optionsFor(fixture.root, 'rust'));
        expect(
          result.findings.some(
            (item) =>
              item.check === 'symlinks' && item.path === '.github/workflows',
          ),
        ).toBe(false);
        expect(result.markdown).not.toContain('workflow-target/ci.yml');
      } finally {
        fixture.cleanup();
      }
    });
  }

  test('git mode: symlinked exceptions file is not read or applied', () => {
    const fixture = prepareFixture('pinned-uses');
    const outside = mkdtempSync(path.join(os.tmpdir(), 'conformance-outexc-'));
    try {
      const target = path.join(outside, 'exceptions.yml');
      writeFileSync(
        target,
        'exceptions:\n  - check: pinned-uses\n    path: .github/workflows/ci.yml\n    reason: OUTSIDE_SECRET_42\n    expires: "2027-06-14"\n',
      );
      const link = path.join(fixture.root, 'conformance-exceptions.yml');
      symlinkSync(target, link);
      git(fixture.root, ['add', '-A']);
      const result = runConformance({
        ...optionsFor(fixture.root, 'rust'),
        strictness: 'enforce',
        exceptions: 'conformance-exceptions.yml',
      });
      expect(
        result.findings.some(
          (item) =>
            item.check === 'exceptions' &&
            item.path === 'conformance-exceptions.yml' &&
            item.message.includes('exceptions file is a symlink; not read'),
        ),
      ).toBe(true);
      expect(result.findings.some((item) => item.check === 'pinned-uses')).toBe(
        true,
      );
      expect(result.excepted).toEqual([]);
      expect(result.exitCode).toBe(1);
      const serialized = [
        result.markdown,
        result.json,
        ...result.annotations,
      ].join('\n');
      expect(serialized).not.toContain('OUTSIDE_SECRET_42');
      expect(serialized).not.toContain(outside);
    } finally {
      fixture.cleanup();
      rmSync(outside, { recursive: true, force: true });
    }
  });

  test('non-git walk mode: symlinked exceptions file is not read or applied', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'conformance-walkexc-'));
    const outside = mkdtempSync(path.join(os.tmpdir(), 'conformance-outexc-'));
    try {
      copyContents(path.join(fixturesRoot, 'rust'), root);
      for (const entry of readdirSync(
        path.join(fixturesRoot, 'fail/pinned-uses'),
        {
          withFileTypes: true,
        },
      )) {
        if (entry.name !== 'fixture.json') {
          cpSync(
            path.join(fixturesRoot, 'fail/pinned-uses', entry.name),
            path.join(root, entry.name),
            { recursive: true },
          );
        }
      }
      const target = path.join(outside, 'exceptions.yml');
      writeFileSync(
        target,
        'exceptions:\n  - check: pinned-uses\n    path: .github/workflows/ci.yml\n    reason: OUTSIDE_SECRET_42\n    expires: "2027-06-14"\n',
      );
      symlinkSync(target, path.join(root, 'conformance-exceptions.yml'));
      const result = runConformance({
        ...optionsFor(root, 'rust'),
        strictness: 'enforce',
        exceptions: 'conformance-exceptions.yml',
      });
      expect(
        result.findings.some(
          (item) =>
            item.check === 'exceptions' &&
            item.message.includes('exceptions file is a symlink; not read'),
        ),
      ).toBe(true);
      expect(result.findings.some((item) => item.check === 'pinned-uses')).toBe(
        true,
      );
      expect(result.excepted).toEqual([]);
      expect(result.exitCode).toBe(1);
      const serialized = [
        result.markdown,
        result.json,
        ...result.annotations,
      ].join('\n');
      expect(serialized).not.toContain('OUTSIDE_SECRET_42');
      expect(serialized).not.toContain(outside);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe('exception validation and visibility', () => {
  function writeEntry(
    root: string,
    entry: {
      check?: string;
      path?: string;
      reason?: string;
      expires?: string;
    },
  ): void {
    const lines = [
      'exceptions:',
      '  - check: ' + (entry.check ?? 'pinned-uses'),
    ];
    if (entry.path !== undefined) {
      lines.push(`    path: '${entry.path}'`);
    }
    if (entry.reason !== undefined) {
      lines.push(`    reason: ${entry.reason}`);
    }
    if (entry.expires !== undefined) {
      lines.push(`    expires: '${entry.expires}'`);
    }
    writeFileSync(
      path.join(root, 'conformance-exceptions.yml'),
      `${lines.join('\n')}\n`,
    );
  }

  function runEntry(entry: Parameters<typeof writeEntry>[1]) {
    const fixture = prepareFixture('pinned-uses');
    try {
      writeEntry(fixture.root, entry);
      return {
        fixture,
        result: runConformance({
          ...optionsFor(fixture.root, 'rust'),
          strictness: 'enforce',
          exceptions: 'conformance-exceptions.yml',
        }),
      };
    } catch (error) {
      fixture.cleanup();
      throw error;
    }
  }

  function expectEntryFailure(
    entry: Parameters<typeof writeEntry>[1],
    message: string,
  ): void {
    const run = runEntry(entry);
    try {
      expect(
        run.result.findings.some(
          (item) =>
            item.check === 'exceptions' && item.message.includes(message),
        ),
      ).toBe(true);
      expect(run.result.excepted).toEqual([]);
      expect(run.result.exitCode).toBe(1);
    } finally {
      run.fixture.cleanup();
    }
  }

  for (const glob of ['*', '**', '**/*']) {
    test(`rejects match-everything glob ${glob}`, () => {
      expectEntryFailure(
        {
          path: glob,
          reason: 'Approved deviation.',
          expires: '2027-06-14',
        },
        `path must name a concrete path or narrow glob, not ${glob}`,
      );
    });
  }

  for (const glob of [
    '**/*.yml',
    '.github/**',
    '.github/workflows/**/*.yml',
    '.github/*/ci.yml',
    '*.yml',
  ]) {
    test(`rejects broad glob ${glob}`, () => {
      expectEntryFailure(
        {
          path: glob,
          reason: 'Approved deviation.',
          expires: '2027-06-14',
        },
        `path must name a concrete path or narrow glob, not ${glob}`,
      );
    });
  }

  test('accepts a final-segment glob under a literal directory', () => {
    const run = runEntry({
      path: '.github/workflows/*.yml',
      reason: 'Approved deviation.',
      expires: '2027-06-14',
    });
    try {
      expect(run.result.findings).toEqual([]);
      expect(run.result.excepted).toHaveLength(1);
      expect(run.result.exitCode).toBe(0);
    } finally {
      run.fixture.cleanup();
    }
  });

  test('rejects duplicate check and path entries', () => {
    const fixture = prepareFixture('pinned-uses');
    try {
      writeFileSync(
        path.join(fixture.root, 'conformance-exceptions.yml'),
        [
          'exceptions:',
          '  - check: pinned-uses',
          "    path: '.github/workflows/ci.yml'",
          '    reason: First approved deviation.',
          "    expires: '2027-06-14'",
          '  - check: pinned-uses',
          "    path: '.github/workflows/ci.yml'",
          '    reason: Duplicate approved deviation.',
          "    expires: '2027-06-14'",
          '',
        ].join('\n'),
      );
      const result = runConformance({
        ...optionsFor(fixture.root, 'rust'),
        strictness: 'enforce',
        exceptions: 'conformance-exceptions.yml',
      });
      expect(
        result.findings.some(
          (item) =>
            item.check === 'exceptions' &&
            item.message.includes(
              'entry 2 duplicates entry 1 for pinned-uses at .github/workflows/ci.yml',
            ),
        ),
      ).toBe(true);
      expect(result.excepted).toHaveLength(1);
      expect(result.appliedExceptions).toHaveLength(1);
      expect(result.exitCode).toBe(1);
    } finally {
      fixture.cleanup();
    }
  });

  test('rejects bracket and brace globs', () => {
    const fixture = prepareFixture('pinned-uses');
    try {
      writeFileSync(
        path.join(fixture.root, 'conformance-exceptions.yml'),
        [
          'exceptions:',
          '  - check: pinned-uses',
          "    path: '.github/workflows/[ci].yml'",
          '    reason: Approved deviation.',
          "    expires: '2027-06-14'",
          '  - check: pinned-uses',
          "    path: '.github/workflows/{ci}.yml'",
          '    reason: Approved deviation.',
          "    expires: '2027-06-14'",
          '',
        ].join('\n'),
      );
      const result = runConformance({
        ...optionsFor(fixture.root, 'rust'),
        strictness: 'enforce',
        exceptions: 'conformance-exceptions.yml',
      });
      const messages = result.findings
        .filter((item) => item.check === 'exceptions')
        .map((item) => item.message);
      expect(messages.some((message) => message.includes('[ci].yml'))).toBe(
        true,
      );
      expect(messages.some((message) => message.includes('{ci}.yml'))).toBe(
        true,
      );
      expect(result.excepted).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });

  test('rejects a parent-directory path', () => {
    expectEntryFailure(
      {
        path: '../outside.yml',
        reason: 'Approved deviation.',
        expires: '2027-06-14',
      },
      'path must name a concrete path or narrow glob, not ../outside.yml',
    );
  });

  test('rejects an absolute path', () => {
    expectEntryFailure(
      {
        path: '/.github/workflows/ci.yml',
        reason: 'Approved deviation.',
        expires: '2027-06-14',
      },
      'path must name a concrete path or narrow glob, not /.github/workflows/ci.yml',
    );
  });

  test('rejects a missing reason', () => {
    expectEntryFailure(
      {
        path: '.github/workflows/ci.yml',
        expires: '2027-06-14',
      },
      'missing required field(s): reason',
    );
  });

  test('accepts expiry exactly 180 days after today', () => {
    const run = runEntry({
      path: '.github/workflows/ci.yml',
      reason: 'Approved deviation.',
      expires: '2027-06-14',
    });
    try {
      expect(run.result.findings).toEqual([]);
      expect(run.result.excepted).toHaveLength(1);
      expect(run.result.exitCode).toBe(0);
    } finally {
      run.fixture.cleanup();
    }
  });

  test('rejects expiry 181 days after today', () => {
    expectEntryFailure(
      {
        path: '.github/workflows/ci.yml',
        reason: 'Approved deviation.',
        expires: '2027-06-15',
      },
      'expires 2027-06-15, more than 180 days after 2026-12-16; use 2027-06-14 or earlier',
    );
  });

  test('rejects an expired entry', () => {
    expectEntryFailure(
      {
        path: '.github/workflows/ci.yml',
        reason: 'Approved deviation.',
        expires: '2026-12-15',
      },
      'expired on 2026-12-15; remove or renew it',
    );
  });

  test('rejects an unknown check', () => {
    expectEntryFailure(
      {
        check: 'not-a-check',
        path: '.github/workflows/ci.yml',
        reason: 'Approved deviation.',
        expires: '2027-06-14',
      },
      'uses unknown check id not-a-check',
    );
  });

  test('rejects the exceptions check', () => {
    expectEntryFailure(
      {
        check: 'exceptions',
        path: 'conformance-exceptions.yml',
        reason: 'Approved deviation.',
        expires: '2027-06-14',
      },
      'must not use the exceptions check',
    );
  });

  test('rejects a stale entry that matches nothing', () => {
    expectEntryFailure(
      {
        path: '.github/workflows/other.yml',
        reason: 'Approved deviation.',
        expires: '2027-06-14',
      },
      'matches no finding; stale exception, remove it',
    );
  });

  test('missing exceptions file fails enforce mode', () => {
    const fixture = prepareBase('rust');
    try {
      const result = cli([
        '--root',
        fixture.root,
        '--languages',
        'rust',
        '--release-kinds',
        'none',
        '--license-policy',
        'rust-dual',
        '--strictness',
        'enforce',
        '--exceptions',
        'missing.yml',
      ]);
      expect(result.status).toBe(1);
      expect(result.stdout).toContain('exceptions file is missing');
    } finally {
      fixture.cleanup();
    }
  });

  test('applied exception emits a notice and is listed in markdown and JSON', () => {
    const run = runEntry({
      path: '.github/workflows/ci.yml',
      reason: 'Approved deviation.',
      expires: '2027-06-14',
    });
    try {
      expect(run.result.findings).toEqual([]);
      expect(run.result.excepted).toHaveLength(1);
      expect(run.result.appliedExceptions).toEqual([
        {
          entry: 1,
          check: 'pinned-uses',
          path: '.github/workflows/ci.yml',
          reason: 'Approved deviation.',
          expires: '2027-06-14',
          matched: 1,
        },
      ]);
      expect(
        run.result.annotations.some((line) =>
          line.startsWith(
            '::notice file=conformance-exceptions.yml,title=conformance/exceptions::entry 1 excepts 1 pinned-uses finding(s) under .github/workflows/ci.yml until 2027-06-14: Approved deviation.',
          ),
        ),
      ).toBe(true);
      expect(run.result.markdown).toContain('### Applied exceptions');
      expect(run.result.markdown).toContain('Approved deviation.');
      const json = JSON.parse(run.result.json) as {
        exceptions?: unknown[];
      };
      expect(json.exceptions).toHaveLength(1);
    } finally {
      run.fixture.cleanup();
    }
  });

  test('CLI with an empty exceptions argument exits zero', () => {
    const fixture = prepareBase('rust');
    try {
      const result = cli([
        '--root',
        fixture.root,
        '--languages',
        'rust',
        '--release-kinds',
        'none',
        '--license-policy',
        'rust-dual',
        '--strictness',
        'report',
        '--exceptions',
        '',
      ]);
      expect(result.status).toBe(0);
    } finally {
      fixture.cleanup();
    }
  });
});

describe('git inventory and cargo-deny policy', () => {
  test('large git indexes stay in git mode and untracked lockfiles are findings', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'conformance-largegit-'));
    try {
      git(root, ['init', '-q']);
      const emptyBlob = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391';
      const rows: string[] = [];
      for (let index = 0; index < 15000; index += 1) {
        const name = `long/${'a'.repeat(80)}/${index.toString().padStart(5, '0')}-${'b'.repeat(40)}`;
        rows.push(`100644 ${emptyBlob}\t${name}`);
      }
      execFileSync('git', ['-C', root, 'update-index', '--index-info'], {
        input: `${rows.join('\n')}\n`,
      });
      writeFileSync(path.join(root, 'Cargo.lock'), 'version = 4\n');
      const result = runConformance({
        root,
        languages: 'none',
        releaseKinds: ['none'],
        licensePolicy: 'ts-mit',
        strictness: 'report',
        today: '2026-12-16',
      });
      expect(result.notGit).toBe(false);
      expect(
        result.findings.some(
          (item) =>
            item.check === 'lockfiles' &&
            item.path === 'Cargo.lock' &&
            item.message.includes('exists but is not committed'),
        ),
      ).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('a failing git ls-files inside a work tree throws', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'conformance-badindex-'));
    try {
      git(root, ['init', '-q']);
      writeFileSync(path.join(root, '.git/index'), 'corrupt index');
      expect(() =>
        runConformance({
          root,
          languages: 'none',
          releaseKinds: ['none'],
          licensePolicy: 'ts-mit',
          strictness: 'report',
          today: '2026-12-16',
        }),
      ).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('cargo-deny advisory database location keys are ignored', () => {
    const fixture = prepareBase('rust');
    try {
      const denyPath = path.join(fixture.root, 'deny.toml');
      const text = readFileSync(denyPath, 'utf8').replace(
        '[advisories]\n',
        '[advisories]\ndb-path = "~/.cargo/advisory-db"\ndb-urls = ["https://github.com/rustsec/advisory-db"]\n',
      );
      writeFileSync(denyPath, text);
      const result = runConformance(optionsFor(fixture.root, 'rust'));
      expect(
        result.findings.filter((item) => item.check === 'cargo-deny'),
      ).toEqual([]);
    } finally {
      fixture.cleanup();
    }
  });
});

describe('annotation edge cases', () => {
  test('empty finding paths omit the file property', () => {
    expect(
      annotation(
        { check: 'clippy', path: '', message: 'internal check error: boom' },
        'enforce',
      ),
    ).toBe('::error title=conformance/clippy::internal check error: boom');
  });
});
