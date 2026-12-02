/**
 * M0 client entry point. PixiJS and the lobby arrive in later phases; this only
 * proves the Vite bundle boots in a browser.
 */
const app = document.querySelector<HTMLElement>('#app');

if (!app) {
  throw new Error('client/index.html is missing the #app mount point');
}

const title = document.createElement('h1');
title.textContent = 'Emberfall';
app.append(title);
