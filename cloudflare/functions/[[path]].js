const UPSTREAM = 'https://vexon-core.vexon-core.workers.dev';

// Keep Pages on the exact Worker site and assets without a second UI bundle.
export async function onRequest({ request }) {
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, UPSTREAM);
  const response = await fetch(new Request(target, request));
  if (incoming.pathname !== '/') return response;
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-store, max-age=0');
  headers.set('Clear-Site-Data', '"cache"');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}
