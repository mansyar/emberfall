/**
 * Static file resolution for the built client.
 *
 * The server serves `client/dist` in production and falls back to the dev
 * plain-text root when no build exists. Resolution is a pure function so the
 * traversal guards are unit tested without booting a server.
 */
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Bun defines `import.meta.dir`; Vitest runs under Node, which exposes the
// module URL instead. Both resolve to the same directory.
const moduleDir = import.meta.dir ?? dirname(fileURLToPath(import.meta.url));

/** The repo `client/dist`, correct from `server/src` and `server/dist`. */
export const DEFAULT_CLIENT_DIR = resolve(moduleDir, '../../client/dist');

/** A drive-qualified path is absolute on Windows and must never be served. */
const WINDOWS_ABSOLUTE = /^[a-zA-Z]:/;

/** A UNC path must never be served either. */
const UNC_PATH = /^\\\\/;

/**
 * Resolves a URL pathname to a file inside `clientDir`, or null when the path
 * is malformed or escapes the directory.
 */
export function resolveStaticPath(clientDir: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  // A NUL byte truncates paths in native calls; absolute forms bypass the join.
  if (decoded.includes('\0') || WINDOWS_ABSOLUTE.test(decoded) || UNC_PATH.test(decoded)) {
    return null;
  }

  const root = resolve(clientDir);
  const relative = decoded.replace(/^[/\\]+/, '');
  const resolved = resolve(root, relative);

  // `..` and encoded variants are only safe once the result stays inside root.
  if (resolved !== root && !resolved.startsWith(root + sep)) {
    return null;
  }

  return resolved;
}

/** Hashed build assets never change under the same URL. */
export function isImmutableAsset(pathname: string): boolean {
  return pathname.startsWith('/assets/');
}
