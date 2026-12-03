/**
 * Canvas text needs the pixel face before Pixi creates its first label; DOM CSS
 * only guarantees the swap. The subset below keeps the helper testable without
 * a browser font stack.
 */
export interface UiFontSet {
  load(font: string): Promise<unknown>;
  readonly ready: Promise<unknown>;
}

function browserFonts(): UiFontSet | undefined {
  if (typeof document === 'undefined') {
    return undefined;
  }
  return document.fonts;
}

/**
 * Resolves once the pixel face is ready (or immediately when the environment
 * has no font set, as in unit tests and non-browser shells). A failed load is
 * logged, not thrown: the CSS fallback stack still renders the UI.
 */
export async function loadUiFont(fonts: UiFontSet | undefined = browserFonts()): Promise<void> {
  if (fonts === undefined) {
    return;
  }
  try {
    await fonts.load('12px Kenpixel');
    await fonts.ready;
  } catch (error) {
    console.warn('Kenpixel did not load; falling back to the monospace stack.', error);
  }
}
