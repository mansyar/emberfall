/**
 * M0 server entry point. Serves a placeholder page on `/`; `/health`, `/ws`, and
 * rooms arrive in Phase 2.
 */
const port = Number(Bun.env.PORT ?? 3000);

const server = Bun.serve({
  port,
  fetch(request) {
    const { pathname } = new URL(request.url);

    if (pathname === '/') {
      return new Response('Emberfall server is running.\n', {
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }

    return new Response('Not found\n', { status: 404 });
  },
});

console.log(`Emberfall server listening on http://localhost:${server.port}`);
