import { isRecord, type CheckContext, type Finding } from '../types';
import { finding, symlinkedConfig } from './util';

interface PresetSpec {
  packageName: string;
  configStem: string;
  rcFile: string;
  rcCanExtend: boolean;
}

function candidates(spec: PresetSpec): string[] {
  return [
    'vite.config.ts',
    'vite.config.mts',
    'vite.config.js',
    'vite.config.mjs',
    `${spec.configStem}.config.ts`,
    `${spec.configStem}.config.mts`,
    `${spec.configStem}.config.js`,
    `${spec.configStem}.config.mjs`,
    spec.rcFile,
  ];
}

function importMatches(text: string, packageName: string): boolean {
  const transpiler = new Bun.Transpiler({ loader: 'ts' });
  return transpiler.scanImports(text).some((entry) => {
    const specifier = entry.path;
    return specifier === packageName || specifier.startsWith(`${packageName}/`);
  });
}

function rcMatches(text: string, packageName: string): boolean {
  const parsed = Bun.JSONC.parse(text);
  if (!isRecord(parsed) || !Array.isArray(parsed.extends)) {
    return false;
  }
  return parsed.extends.some(
    (value) => typeof value === 'string' && value.includes(packageName),
  );
}

function checkPreset(ctx: CheckContext, spec: PresetSpec): Finding[] {
  const findings: Finding[] = [];
  let present = false;
  let firstExisting: string | null = null;
  for (const file of candidates(spec)) {
    if (!ctx.repo.hasTracked(file)) {
      continue;
    }
    firstExisting ??= file;
    const symlinked = symlinkedConfig(ctx, file, 'oxc-presets');
    if (symlinked !== null) {
      findings.push(symlinked);
      continue;
    }
    const text = ctx.repo.read(file);
    if (text === null) {
      continue;
    }
    try {
      if (file.endsWith('.json')) {
        if (spec.rcCanExtend && rcMatches(text, spec.packageName)) {
          present = true;
        }
      } else if (importMatches(text, spec.packageName)) {
        present = true;
      }
    } catch (error) {
      findings.push(
        finding(
          'oxc-presets',
          file,
          `config parse error: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
    }
  }
  if (!present) {
    findings.push(
      finding(
        'oxc-presets',
        firstExisting ?? `${spec.configStem}.config.ts`,
        `missing ${spec.packageName} preset`,
      ),
    );
  }
  return findings;
}

export function checkOxcPresets(ctx: CheckContext): Finding[] {
  return [
    ...checkPreset(ctx, {
      packageName: '@qntx/oxlint',
      configStem: 'oxlint',
      rcFile: '.oxlintrc.json',
      rcCanExtend: true,
    }),
    ...checkPreset(ctx, {
      packageName: '@qntx/oxfmt',
      configStem: 'oxfmt',
      rcFile: '.oxfmtrc.json',
      rcCanExtend: false,
    }),
  ];
}
