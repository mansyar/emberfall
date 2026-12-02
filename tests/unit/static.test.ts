import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { isImmutableAsset, resolveStaticPath } from '../../server/src/static.ts';

const CLIENT_DIR = resolve('client/dist');

describe('resolveStaticPath', () => {
  it('keeps a nested asset inside the client directory', () => {
    expect(resolveStaticPath(CLIENT_DIR, '/assets/app-1a2b.js')).toBe(
      resolve(CLIENT_DIR, 'assets/app-1a2b.js'),
    );
  });

  it('maps the root path to the client directory', () => {
    expect(resolveStaticPath(CLIENT_DIR, '/')).toBe(CLIENT_DIR);
  });

  it('returns null when .. climbs out of the client directory', () => {
    expect(resolveStaticPath(CLIENT_DIR, '/../secret.txt')).toBeNull();
    expect(resolveStaticPath(CLIENT_DIR, '/assets/../../secret.txt')).toBeNull();
  });

  it('returns null for an encoded .. escape', () => {
    expect(resolveStaticPath(CLIENT_DIR, '/%2e%2e/secret.txt')).toBeNull();
  });

  it('returns null for an absolute path', () => {
    expect(resolveStaticPath(CLIENT_DIR, 'C:/Windows/win.ini')).toBeNull();
  });

  it('returns null for a NUL byte', () => {
    expect(resolveStaticPath(CLIENT_DIR, '/assets/app%00.js')).toBeNull();
  });

  it('returns null for a malformed percent escape', () => {
    expect(resolveStaticPath(CLIENT_DIR, '/assets/%zz.js')).toBeNull();
  });
});

describe('isImmutableAsset', () => {
  it('treats a hashed build asset as immutable', () => {
    expect(isImmutableAsset('/assets/index-9f86d0.js')).toBe(true);
  });

  it('leaves the html entry point cacheable', () => {
    expect(isImmutableAsset('/index.html')).toBe(false);
  });
});
