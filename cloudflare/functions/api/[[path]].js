const UPSTREAM = 'https://vexon-core.vexon-core.workers.dev';

export async function onRequest({ request }) {
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, UPSTREAM);
  const forwarded = new Request(target, request);
  return fetch(forwarded);
}
