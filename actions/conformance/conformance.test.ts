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
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runConformance } from './lib/run';
import { annotation } from './lib/report';
import { CHECK_IDS, type Languages, type LicensePolicy } from './lib/types';

const actionDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(actionDir, '../..');
const fixturesRoot = path.join(repoRoot, 'fixtures/conformance');

interface FixtureMeta {
  base: 'rust' | 'typescript';
  remove?: string[];
  untrack?: string[];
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
  const cleanup = (): void => rmSync(root, { recursive: true, force: true });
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
    releaseKind: 'none' as const,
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
  test('all fourteen check ids have a fixture', () => {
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
      } finally {
        fixture.cleanup();
      }
    });
  }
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
        '--release-kind',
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
        '--release-kind',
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
        '--release-kind',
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
      '--release-kind',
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
      '--release-kind',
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

describe('exceptions, catalog resolution, annotations, and inventory fallback', () => {
  test('an unexpired exception marks a finding excepted and enforce passes', () => {
    const fixture = prepareFixture('pinned-uses');
    try {
      writeFileSync(
        path.join(fixture.root, 'conformance-exceptions.yml'),
        `exceptions:\n  - check: pinned-uses\n    path: .github/workflows/ci.yml\n    reason: Test coverage for exception semantics.\n    expires: "2027-06-30"\n`,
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
      pkg.catalog = { typescript: '7.0.2' };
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

  test('pinned-uses exempts same-repository refs and requires full versions on qntx pins', () => {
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
          '      - uses: docker://alpine:3',
          '',
        ].join('\n'),
      );
      const messages = runConformance(optionsFor(fixture.root, 'rust'))
        .findings.filter((item) => item.check === 'pinned-uses')
        .map((item) => item.message);
      expect(messages).toHaveLength(2);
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
        '--release-kind',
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
