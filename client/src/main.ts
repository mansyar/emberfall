/**
 * Browser bootstrap: resolve the document, compose the app, and start it.
 *
 * All state and wiring live in `./app`; this file only supplies DOM access and
 * owns the page lifecycle so the composition root stays importable in node.
 */
import { createApp } from './app';

const app = createApp({
  lookup: <T extends Element>(selector: string) => document.querySelector<T>(selector),
});

/** Kept for the settings surface; no in-repo module imports this symbol today. */
export const audio = app.audio;

app.start();
window.addEventListener('pagehide', () => app.dispose());
