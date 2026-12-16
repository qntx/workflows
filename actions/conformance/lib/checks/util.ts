import {
  isRecord,
  type CheckContext,
  type Finding,
  type CheckId,
} from '../types';

export function finding(
  check: CheckId,
  path: string,
  message: string,
): Finding {
  return { check, path, message };
}

export function symlinkedConfig(
  ctx: CheckContext,
  path: string,
  check: CheckId,
): Finding | null {
  return ctx.repo.isSymlink(path)
    ? finding(
        check,
        path,
        'is a symlink; configuration is not read through symlinks',
      )
    : null;
}

function readConfig(
  ctx: CheckContext,
  path: string,
  check: CheckId,
): { text?: string; error?: Finding } {
  const symlinked = symlinkedConfig(ctx, path, check);
  if (symlinked !== null) {
    return { error: symlinked };
  }
  const text = ctx.repo.read(path);
  if (text === null) {
    return { error: finding(check, path, 'required file is missing') };
  }
  return { text };
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, index) => deepEqual(value, b[index]))
    );
  }
  if (isRecord(a) || isRecord(b)) {
    if (!isRecord(a) || !isRecord(b)) {
      return false;
    }
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    return (
      aKeys.length === bKeys.length &&
      aKeys.every(
        (key) =>
          Object.prototype.hasOwnProperty.call(b, key) &&
          deepEqual(a[key], b[key]),
      )
    );
  }
  return false;
}

export function flatten(value: unknown, prefix = ''): Map<string, unknown> {
  const out = new Map<string, unknown>();
  if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      const childKey = prefix === '' ? key : `${prefix}.${key}`;
      if (isRecord(child)) {
        for (const [nested, nestedValue] of flatten(child, childKey)) {
          out.set(nested, nestedValue);
        }
      } else {
        out.set(childKey, child);
      }
    }
  }
  return out;
}

export function parseTomlFile(
  ctx: CheckContext,
  path: string,
  check: CheckId,
): { value?: unknown; error?: Finding } {
  const input = readConfig(ctx, path, check);
  if (input.error !== undefined) {
    return { error: input.error };
  }
  try {
    return { value: Bun.TOML.parse(input.text ?? '') };
  } catch (error) {
    return {
      error: finding(
        check,
        path,
        `TOML parse error: ${error instanceof Error ? error.message : String(error)}`,
      ),
    };
  }
}

export function parseJsoncFile(
  ctx: CheckContext,
  path: string,
  check: CheckId,
): { value?: unknown; error?: Finding } {
  const input = readConfig(ctx, path, check);
  if (input.error !== undefined) {
    return { error: input.error };
  }
  try {
    return { value: Bun.JSONC.parse(input.text ?? '') };
  } catch (error) {
    return {
      error: finding(
        check,
        path,
        `JSON parse error: ${error instanceof Error ? error.message : String(error)}`,
      ),
    };
  }
}

export function globMatch(pattern: string, value: string): boolean {
  try {
    return new (
      Bun.Glob as unknown as new (
        glob: string,
        options: { dot: boolean },
      ) => Bun.Glob
    )(pattern, { dot: true }).match(value);
  } catch {
    return false;
  }
}

export function normalizedDirectory(file: string): string {
  const index = file.lastIndexOf('/');
  return index === -1 ? '/' : `/${file.slice(0, index)}`;
}

export function normalizeDependabotPattern(pattern: string): string {
  const withSlash = pattern.startsWith('/') ? pattern : `/${pattern}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : withSlash;
}

export function cargoWorkspace(
  ctx: CheckContext,
  check: CheckId,
): {
  cargo?: Record<string, unknown>;
  error?: Finding;
} {
  const parsed = parseTomlFile(ctx, 'Cargo.toml', check);
  if (parsed.error !== undefined) {
    return { error: parsed.error };
  }
  if (!isRecord(parsed.value) || !isRecord(parsed.value.workspace)) {
    return {
      error: finding(
        check,
        'Cargo.toml',
        'root Cargo.toml must contain a [workspace] table for Rust checks',
      ),
    };
  }
  return { cargo: parsed.value };
}
