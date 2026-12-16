import { execFileSync } from 'node:child_process';
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  realpathSync,
} from 'node:fs';
import path from 'node:path';
import type { Repository } from './types';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'target', 'dist']);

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

export function inventory(rootInput: string): Repository {
  const root = realpathSync(rootInput);
  const files = walk(root);
  let tracked = new Set<string>();
  let isGit = false;
  try {
    const output = execFileSync(
      'git',
      ['-C', root, 'ls-files', '-z', '--cached'],
      {
        encoding: 'buffer',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    isGit = true;
    for (const part of output.toString('utf8').split('\0')) {
      if (part.length === 0) {
        continue;
      }
      const normalized = normalizeRepoPath(part);
      if (!normalized.startsWith('../') && normalized !== '..') {
        tracked.add(normalized);
      }
    }
  } catch {
    tracked = new Set(files);
  }

  return {
    root,
    tracked,
    files,
    isGit,
    read(file) {
      const full = path.join(root, file);
      try {
        return readFileSync(full, 'utf8');
      } catch {
        return null;
      }
    },
    readBuffer(file) {
      const full = path.join(root, file);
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
    hasFile(file) {
      return (
        files.has(normalizeRepoPath(file)) || existsSync(path.join(root, file))
      );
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
