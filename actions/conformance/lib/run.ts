import {
  CHECK_IDS,
  compareFindings,
  type CheckId,
  type CheckResult,
  type ConformanceOptions,
  type ConformanceResult,
  type Finding,
} from './types';
import { loadTemplates, loadVersions } from './data';
import { inventory } from './repo';
import { checkPinnedUses } from './checks/pinned-uses';
import { checkDependabot } from './checks/dependabot';
import { checkLockfiles } from './checks/lockfiles';
import { checkVersionFiles } from './checks/version-files';
import { checkLicense } from './checks/license';
import { checkRequiredFiles } from './checks/required-files';
import { checkReadmeStyle } from './checks/readme-style';
import { checkSymlinks } from './checks/symlinks';
import { checkTsconfig } from './checks/tsconfig';
import { checkOxcPresets } from './checks/oxc-presets';
import { checkTypeScriptPackages } from './checks/typescript-packages';
import { checkRustfmt } from './checks/rustfmt';
import { checkClippy } from './checks/clippy';
import { checkWorkspaceLints } from './checks/workspace-lints';
import { checkCargoDeny } from './checks/cargo-deny';
import { applyExceptions } from './exceptions';
import {
  annotation,
  buildJson,
  buildMarkdown,
  noticeAnnotation,
} from './report';

const CHECKS: Record<
  Exclude<CheckId, 'exceptions'>,
  (ctx: Parameters<typeof checkPinnedUses>[0]) => Finding[]
> = {
  'pinned-uses': checkPinnedUses,
  dependabot: checkDependabot,
  lockfiles: checkLockfiles,
  'version-files': checkVersionFiles,
  license: checkLicense,
  'required-files': checkRequiredFiles,
  'readme-style': checkReadmeStyle,
  symlinks: checkSymlinks,
  tsconfig: checkTsconfig,
  'oxc-presets': checkOxcPresets,
  'typescript-packages': checkTypeScriptPackages,
  rustfmt: checkRustfmt,
  clippy: checkClippy,
  'workspace-lints': checkWorkspaceLints,
  'cargo-deny': checkCargoDeny,
};

function applicable(
  check: CheckId,
  languages: ConformanceOptions['languages'],
): boolean {
  if (['tsconfig', 'oxc-presets', 'typescript-packages'].includes(check)) {
    return languages === 'typescript' || languages === 'both';
  }
  if (['rustfmt', 'clippy', 'workspace-lints', 'cargo-deny'].includes(check)) {
    return languages === 'rust' || languages === 'both';
  }
  return true;
}

export function runConformance(options: ConformanceOptions): ConformanceResult {
  const versions = loadVersions();
  const templates = loadTemplates();
  const repo = inventory(options.root);
  const ctx = {
    repo,
    versions,
    templates,
    licensePolicy: options.licensePolicy,
    repositoryName: options.repositoryName,
    repositoryVisibility: options.repositoryVisibility,
  };
  const rawFindings: Finding[] = [];
  for (const check of CHECK_IDS) {
    if (check === 'exceptions' || !applicable(check, options.languages)) {
      continue;
    }
    try {
      rawFindings.push(...CHECKS[check](ctx));
    } catch (error) {
      rawFindings.push({
        check,
        path: '',
        message: `internal check error: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
  rawFindings.sort(compareFindings);

  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const applied = applyExceptions(repo, options.exceptions, rawFindings, today);
  const findings = [...applied.findings, ...applied.exceptionFindings].sort(
    compareFindings,
  );
  const excepted = [...applied.excepted].sort(compareFindings);

  const results: CheckResult[] = CHECK_IDS.map((check) => {
    if (!applicable(check, options.languages)) {
      return { check, status: 'skipped', findings: [], excepted: [] };
    }
    const checkFindings = findings.filter((item) => item.check === check);
    const checkExcepted = excepted.filter((item) => item.check === check);
    return {
      check,
      status: checkFindings.length === 0 ? 'pass' : 'findings',
      findings: checkFindings,
      excepted: checkExcepted,
    };
  });

  const effectiveOptions = { ...options, today };
  const markdown = buildMarkdown({
    options: effectiveOptions,
    versions,
    results,
    findings,
    excepted,
    appliedExceptions: applied.appliedExceptions,
    notGit: !repo.isGit,
  });
  const json = buildJson({
    options: effectiveOptions,
    versions,
    results,
    appliedExceptions: applied.appliedExceptions,
  });
  const annotations = findings.map((item) =>
    annotation(item, options.strictness),
  );
  if (options.exceptions !== undefined && options.exceptions !== '') {
    for (const entry of applied.appliedExceptions) {
      annotations.push(
        noticeAnnotation(
          options.exceptions,
          'conformance/exceptions',
          `entry ${entry.entry} excepts ${entry.matched} ${entry.check} finding(s) under ${entry.path} until ${entry.expires}: ${entry.reason}`,
        ),
      );
    }
  }
  const exitCode =
    options.strictness === 'enforce' && findings.length > 0 ? 1 : 0;
  return {
    options: effectiveOptions,
    versions,
    results,
    findings,
    excepted,
    appliedExceptions: applied.appliedExceptions,
    markdown,
    json,
    annotations,
    exitCode,
    notGit: !repo.isGit,
  };
}
