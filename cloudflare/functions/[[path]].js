const UPSTREAM = 'https://vexon-core.vexon-core.workers.dev';

// Keep Pages on the exact Worker site and assets without a second UI bundle.
export async function onRequest({ request }) {
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, UPSTREAM);
  return fetch(new Request(target, request));
}
