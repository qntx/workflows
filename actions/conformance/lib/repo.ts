import { execFileSync, spawnSync } from 'node:child_process';
import {
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import type { Repository } from './types';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'target', 'dist']);
const LS_FILES_MAX_BUFFER = 1024 * 1024 * 1024;

export function posixPath(value: string): string {
  return value.split(path.sep).join('/');
}

export function normalizeRepoPath(value: string): string {
  return posixPath(value).replace(/^\.\//, '').replace(/\/+/g, '/');
}

function walk(root: string): Set<string> {
  const out = new Set<string>();
  const visit = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) {
        continue;
      }
      const full = path.join(dir, entry.name);
      const rel = normalizeRepoPath(path.relative(root, full));
      if (entry.isDirectory()) {
        visit(full);
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        out.add(rel);
      }
    }
  };
  visit(root);
  return out;
}

function regularFilePath(root: string, file: string): string | null {
  if (path.isAbsolute(file)) {
    return null;
  }
  const normalized = normalizeRepoPath(file);
  const parts = normalized.split('/');
  if (
    normalized === '' ||
    parts.some((part) => part === '' || part === '.' || part === '..')
  ) {
    return null;
  }
  let current = root;
  let stat;
  for (const part of parts) {
    current = path.join(current, part);
    try {
      stat = lstatSync(current);
    } catch {
      return null;
    }
    if (stat.isSymbolicLink()) {
      return null;
    }
  }
  return stat !== undefined && stat.isFile() ? current : null;
}

function targetOutside(root: string, file: string): boolean {
  try {
    return !isInside(root, realpathSync(path.join(root, file)));
  } catch {
    return true;
  }
}

function gitWorkTree(root: string): boolean {
  const result = spawnSync(
    'git',
    ['-C', root, 'rev-parse', '--is-inside-work-tree'],
    { encoding: 'utf8' },
  );
  if (result.error !== undefined) {
    throw result.error;
  }
  if (result.status !== 0) {
    if ((result.stderr ?? '').includes('not a git repository')) {
      return false;
    }
    throw new Error(
      `git rev-parse failed: ${(result.stderr ?? '').trim() || `exit ${result.status}`}`,
    );
  }
  const answer = (result.stdout ?? '').trim();
  if (answer === 'true') {
    return true;
  }
  if (answer === 'false') {
    return false;
  }
  throw new Error(`unexpected git rev-parse output: ${answer}`);
}

export function inventory(rootInput: string): Repository {
  const root = realpathSync(rootInput);
  const files = walk(root);
  let tracked: Set<string>;
  const isGit = gitWorkTree(root);
  if (isGit) {
    tracked = new Set<string>();
    const output = execFileSync(
      'git',
      ['-C', root, 'ls-files', '-z', '--cached'],
      {
        encoding: 'buffer',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: LS_FILES_MAX_BUFFER,
      },
    );
    for (const part of output.toString('utf8').split('\0')) {
      if (part.length === 0) {
        continue;
      }
      const normalized = normalizeRepoPath(part);
      if (!normalized.startsWith('../') && normalized !== '..') {
        tracked.add(normalized);
      }
    }
  } else {
    tracked = new Set(files);
  }

  const symlinks = new Set<string>();
  const externalSymlinks = new Set<string>();
  for (const file of isGit ? tracked : files) {
    try {
      if (!lstatSync(path.join(root, file)).isSymbolicLink()) {
        continue;
      }
    } catch {
      continue;
    }
    symlinks.add(file);
    if (targetOutside(root, file)) {
      externalSymlinks.add(file);
    }
  }

  return {
    root,
    tracked,
    files,
    symlinks,
    isGit,
    read(file) {
      const full = regularFilePath(root, file);
      if (full === null) {
        return null;
      }
      try {
        return readFileSync(full, 'utf8');
      } catch {
        return null;
      }
    },
    readBuffer(file) {
      const full = regularFilePath(root, file);
      if (full === null) {
        return null;
      }
      try {
        return readFileSync(full);
      } catch {
        return null;
      }
    },
    trackedFiles() {
      return [...tracked].sort();
    },
    hasTracked(file) {
      return tracked.has(normalizeRepoPath(file));
    },
    isSymlink(file) {
      return symlinks.has(normalizeRepoPath(file));
    },
    isExternalSymlink(file) {
      return externalSymlinks.has(normalizeRepoPath(file));
    },
  };
}

export function dirnamePosix(file: string): string {
  const normalized = normalizeRepoPath(file);
  const index = normalized.lastIndexOf('/');
  return index === -1 ? '.' : normalized.slice(0, index);
}

export function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative === '' ||
    (!relative.startsWith('..') && !path.isAbsolute(relative))
  );
}

export function resolveRoot(
  input: string,
  cwd: string,
  workspace?: string,
): string {
  const hasWorkspace = workspace !== undefined && workspace !== '';
  if (hasWorkspace) {
    if (path.isAbsolute(input)) {
      throw new Error('--root must be relative to GITHUB_WORKSPACE');
    }
    if (input.split(/[\\/]+/).includes('..')) {
      throw new Error('--root must not contain ..');
    }
  }
  const base = hasWorkspace ? (workspace as string) : cwd;
  const candidate = path.resolve(base, input);
  const resolved = realpathSync(candidate);
  if (!statSync(resolved).isDirectory()) {
    throw new Error(`--root is not a directory: ${input}`);
  }
  if (hasWorkspace) {
    const workspaceRoot = realpathSync(workspace as string);
    if (!isInside(workspaceRoot, resolved)) {
      throw new Error(`--root escapes GITHUB_WORKSPACE: ${input}`);
    }
  }
  return resolved;
}
