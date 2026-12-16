import type { CheckContext, Finding } from '../types';
import { finding, symlinkedConfig } from './util';

function identify(text: string): 'mit' | 'apache' | 'agpl' | 'unknown' {
  if (text.includes('Permission is hereby granted, free of charge')) {
    return 'mit';
  }
  if (text.includes('Apache License') && text.includes('Version 2.0')) {
    return 'apache';
  }
  if (
    text.includes('GNU AFFERO GENERAL PUBLIC LICENSE') &&
    text.includes('Version 3')
  ) {
    return 'agpl';
  }
  return 'unknown';
}

function requireLicense(
  ctx: CheckContext,
  path: string,
  expected: 'mit' | 'apache' | 'agpl',
): Finding | null {
  const symlinked = symlinkedConfig(ctx, path, 'license');
  if (symlinked !== null) {
    return symlinked;
  }
  const text = ctx.repo.read(path);
  const name = { mit: 'MIT', apache: 'Apache-2.0', agpl: 'AGPL-3.0' }[expected];
  if (text === null) {
    return finding('license', path, `missing required ${name} license file`);
  }
  const actual = identify(text);
  if (actual !== expected) {
    return finding(
      'license',
      path,
      `license text does not identify as ${name}`,
    );
  }
  return null;
}

export function checkLicense(ctx: CheckContext): Finding[] {
  const findings: Finding[] = [];
  if (ctx.licensePolicy === 'rust-dual') {
    for (const failure of [
      requireLicense(ctx, 'LICENSE-MIT', 'mit'),
      requireLicense(ctx, 'LICENSE-APACHE', 'apache'),
    ]) {
      if (failure !== null) {
        findings.push(failure);
      }
    }
  } else if (ctx.licensePolicy === 'ts-mit') {
    const failure = requireLicense(ctx, 'LICENSE', 'mit');
    if (failure !== null) {
      findings.push(failure);
    }
  } else if (ctx.licensePolicy === 'agpl-exception') {
    const failure = requireLicense(ctx, 'LICENSE', 'agpl');
    if (failure !== null) {
      findings.push(failure);
    }
  }
  return findings;
}
