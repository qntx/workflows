import type {
  AppliedException,
  CheckResult,
  ConformanceOptions,
  ExceptedFinding,
  Finding,
  Versions,
} from './types';

function cell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function bulletFinding(item: Finding): string {
  return item.path === ''
    ? `- ${item.message}`
    : `- \`${item.path}\`: ${item.message}`;
}

export function buildMarkdown(input: {
  options: ConformanceOptions;
  versions: Versions;
  results: CheckResult[];
  findings: Finding[];
  excepted: ExceptedFinding[];
  appliedExceptions: AppliedException[];
  notGit: boolean;
}): string {
  const {
    options,
    versions,
    results,
    findings,
    excepted,
    appliedExceptions,
    notGit,
  } = input;
  const lines: string[] = ['## CI / Conformance', ''];
  if (options.strictness === 'report') {
    lines.push('Report mode: findings do not fail the job.', '');
  }
  lines.push(
    `- strictness: ${options.strictness}`,
    `- languages: ${options.languages}`,
    `- release-kinds: ${options.releaseKinds.join(', ')}`,
    `- license-policy: ${options.licensePolicy}`,
    `- exceptions: ${options.exceptions === undefined || options.exceptions === '' ? 'none' : options.exceptions}`,
    `- versions: bun ${versions.toolchains.bun}, node ${versions.toolchains.node}, python ${versions.toolchains.python}, uv ${versions.toolchains.uv}, rust ${versions.toolchains.rust}, rust-nightly ${versions.toolchains['rust-nightly']}`,
    `- packages: typescript ${versions.packages.typescript}, @qntx/tsconfig ${versions.packages['@qntx/tsconfig']}, @qntx/oxlint ${versions.packages['@qntx/oxlint']}, @qntx/oxfmt ${versions.packages['@qntx/oxfmt']}`,
  );
  if (notGit) {
    lines.push(
      '- inventory: not a git repository; committed-state checks use the working tree',
    );
  }
  if (options.licensePolicy === 'private-unreleased') {
    lines.push('- license: license decision left to owner');
  }
  if (options.languages === 'rust' || options.languages === 'both') {
    lines.push(
      '- workspace-lints limitation: clippy group membership is not available offline; extra repository lint entries are not judged',
    );
  }
  lines.push(
    '',
    '| Check | Result | Findings | Excepted |',
    '| --- | --- | ---: | ---: |',
  );
  for (const result of results) {
    lines.push(
      `| ${result.check} | ${result.status} | ${result.findings.length} | ${result.excepted.length} |`,
    );
  }
  lines.push('', '### Findings', '');
  if (findings.length === 0) {
    lines.push('None.');
  } else {
    for (const result of results) {
      if (result.findings.length === 0) {
        continue;
      }
      lines.push('', `#### ${result.check}`, '');
      for (const item of result.findings) {
        lines.push(cell(bulletFinding(item)));
      }
    }
  }
  lines.push('', '### Applied exceptions', '');
  if (appliedExceptions.length === 0) {
    lines.push('None.');
  } else {
    lines.push(
      '',
      '| Entry | Check | Path | Matched | Expires | Reason |',
      '| ---: | --- | --- | ---: | --- | --- |',
    );
    for (const item of appliedExceptions) {
      lines.push(
        `| ${item.entry} | ${item.check} | \`${cell(item.path)}\` | ${item.matched} | ${item.expires} | ${cell(item.reason)} |`,
      );
    }
  }
  lines.push('', '### Excepted findings', '');
  if (excepted.length === 0) {
    lines.push('None.');
  } else {
    for (const result of results) {
      if (result.excepted.length === 0) {
        continue;
      }
      lines.push('', `#### ${result.check}`, '');
      for (const item of result.excepted) {
        lines.push(
          cell(
            `- \`${item.path}\`: ${item.message} — ${item.reason} (expires ${item.expires})`,
          ),
        );
      }
    }
  }
  lines.push('');
  return lines.join('\n');
}

export function buildJson(input: {
  options: ConformanceOptions;
  versions: Versions;
  results: CheckResult[];
  appliedExceptions: AppliedException[];
}): string {
  return `${JSON.stringify(
    {
      inputs: {
        root: input.options.root,
        languages: input.options.languages,
        'release-kinds': input.options.releaseKinds,
        'license-policy': input.options.licensePolicy,
        strictness: input.options.strictness,
        exceptions: input.options.exceptions ?? '',
        'repository-name': input.options.repositoryName ?? '',
        'repository-visibility': input.options.repositoryVisibility ?? '',
        out: input.options.out ?? '',
        today: input.options.today,
      },
      versions: input.versions,
      exceptions: input.appliedExceptions,
      results: input.results,
    },
    null,
    2,
  )}\n`;
}

function escapeData(value: string): string {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function escapeProperty(value: string): string {
  return escapeData(value).replace(/,/g, '%2C').replace(/:/g, '%3A');
}

function command(
  level: 'notice' | 'warning' | 'error',
  path: string,
  title: string,
  message: string,
): string {
  const properties = [
    ...(path === '' ? [] : [`file=${escapeProperty(path)}`]),
    `title=${escapeProperty(title)}`,
  ].join(',');
  return `::${level} ${properties}::${escapeData(message)}`;
}

export function annotation(
  item: Finding,
  strictness: 'report' | 'enforce',
): string {
  const level = strictness === 'enforce' ? 'error' : 'warning';
  return command(level, item.path, `conformance/${item.check}`, item.message);
}

export function noticeAnnotation(
  path: string,
  title: string,
  message: string,
): string {
  return command('notice', path, title, message);
}
