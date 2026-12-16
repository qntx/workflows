import { isRecord, type CheckContext, type Finding } from '../types';
import { finding, symlinkedConfig } from './util';

const PACKAGES = [
  '@qntx/tsconfig',
  '@qntx/oxlint',
  '@qntx/oxfmt',
  'typescript',
] as const;

type PackageName = (typeof PACKAGES)[number];

function catalogs(root: unknown): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  const readCatalog = (value: unknown, name: string): void => {
    if (!isRecord(value)) {
      return;
    }
    const entries: Record<string, string> = {};
    for (const [key, version] of Object.entries(value)) {
      if (typeof version === 'string') {
        entries[key] = version;
      }
    }
    out[name] = { ...out[name], ...entries };
  };
  if (isRecord(root)) {
    readCatalog(root.catalog, 'default');
    if (isRecord(root.catalogs)) {
      for (const [name, catalog] of Object.entries(root.catalogs)) {
        readCatalog(catalog, name);
      }
    }
    if (isRecord(root.workspaces)) {
      readCatalog(root.workspaces.catalog, 'default');
      if (isRecord(root.workspaces.catalogs)) {
        for (const [name, catalog] of Object.entries(
          root.workspaces.catalogs,
        )) {
          readCatalog(catalog, name);
        }
      }
    }
  }
  return out;
}

function dependencySpecs(value: unknown): Map<PackageName, string> {
  const out = new Map<PackageName, string>();
  if (!isRecord(value)) {
    return out;
  }
  for (const sectionName of ['dependencies', 'devDependencies']) {
    const section = value[sectionName];
    if (!isRecord(section)) {
      continue;
    }
    for (const name of PACKAGES) {
      const spec = section[name];
      if (typeof spec === 'string') {
        out.set(name, spec);
      }
    }
  }
  return out;
}

function resolveCatalog(
  spec: string,
  catalogsValue: Record<string, Record<string, string>>,
  name: PackageName,
): string | null {
  if (!spec.startsWith('catalog:')) {
    return spec;
  }
  const catalogName = spec.slice('catalog:'.length) || 'default';
  return catalogsValue[catalogName]?.[name] ?? null;
}

export function checkTypeScriptPackages(ctx: CheckContext): Finding[] {
  const findings: Finding[] = [];
  const rootSymlinked = symlinkedConfig(
    ctx,
    'package.json',
    'typescript-packages',
  );
  const rootParsed = ((): unknown => {
    if (rootSymlinked !== null) {
      return null;
    }
    const text = ctx.repo.read('package.json');
    if (text === null) {
      return null;
    }
    try {
      return Bun.JSONC.parse(text);
    } catch {
      return undefined;
    }
  })();

  if (rootParsed === null && rootSymlinked === null) {
    findings.push(
      finding(
        'typescript-packages',
        'package.json',
        'root package.json is missing',
      ),
    );
  } else if (rootParsed === undefined) {
    findings.push(
      finding(
        'typescript-packages',
        'package.json',
        'root package.json fails to parse',
      ),
    );
  } else if (rootSymlinked === null) {
    const specs = dependencySpecs(rootParsed);
    for (const name of PACKAGES) {
      if (!specs.has(name)) {
        findings.push(
          finding(
            'typescript-packages',
            'package.json',
            `root package.json must declare ${name}`,
          ),
        );
      }
    }
  }

  const catalogValues = catalogs(isRecord(rootParsed) ? rootParsed : null);
  for (const file of ctx.repo.trackedFiles()) {
    if (!/(^|\/)package\.json$/.test(file)) {
      continue;
    }
    const symlinked = symlinkedConfig(ctx, file, 'typescript-packages');
    if (symlinked !== null) {
      findings.push(symlinked);
      continue;
    }
    const text = ctx.repo.read(file);
    if (text === null) {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = Bun.JSONC.parse(text);
    } catch (error) {
      findings.push(
        finding(
          'typescript-packages',
          file,
          `JSON parse error: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
      continue;
    }
    for (const [name, rawSpec] of dependencySpecs(parsed)) {
      const expected = ctx.versions.packages[name];
      const spec = resolveCatalog(rawSpec, catalogValues, name);
      if (spec !== expected) {
        const shown =
          spec === null ? `${rawSpec} (unresolved catalog entry)` : rawSpec;
        findings.push(
          finding(
            'typescript-packages',
            file,
            `${name} version is ${shown}; expected exact ${expected} from versions.json`,
          ),
        );
      }
    }
  }
  return findings;
}
