/**
 * Cloudflare Worker in front of the static site. It only handles one URL:
 *
 *   POST /__payload-publish   Payload afterChange hook
 *                             → verifies Bearer REVALIDATE_SECRET
 *                             → starts the GitHub Action that rebuilds and deploys the site
 *
 * Secrets (npx wrangler secret put …): REVALIDATE_SECRET, GITHUB_TOKEN
 * Variable (wrangler.jsonc): GITHUB_REPO = "owner/name".
 */
const enc = (s) => new TextEncoder().encode(s);
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/__payload-publish') return env.ASSETS.fetch(request);
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
    if (!env.REVALIDATE_SECRET || !env.GITHUB_TOKEN || !env.GITHUB_REPO) {
      return new Response('Not configured', { status: 503 });
    }

    const auth = request.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!sameText(token, env.REVALIDATE_SECRET)) return new Response('Invalid secret', { status: 401 });

    let event = {};
    try {
      event = await request.json();
    } catch {
      /* ignore */
    }

    const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'luken-astro-payload-publish',
      },
      body: JSON.stringify({
        event_type: 'payload-publish',
        client_payload: {
          operation: event.operation ?? null,
          slug: event.slug ?? null,
        },
      }),
    });
    if (!res.ok) return new Response(`GitHub refused the rebuild: ${res.status}`, { status: 502 });
    return new Response('Rebuild started', { status: 202 });
  },
};
