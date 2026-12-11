/**
 * Cloudflare Worker in front of the static site.
 *
 * HTML pages: if that path has GrapesJS HTML saved in Payload, swap it in
 * (and its CSS) so a save shows up on refresh. Everything else is the static asset.
 *
 * POST /__payload-publish   still starts a GitHub rebuild when that is configured.
 */
const PAYLOAD_ORIGIN = 'https://luken-cms.vercel.app'

function sameText(a, b) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

function pagePath(pathname) {
  if (pathname === '/' || pathname === '') return '/'
  const path = pathname.endsWith('/') ? pathname : `${pathname}/`
  return path
}

function wantsHtml(request, url) {
  if (request.method !== 'GET') return false
  const last = url.pathname.split('/').pop() || ''
  if (last.includes('.') && !last.endsWith('.html')) return false
  return true
}

function fragment(html) {
  return String(html || '')
    .trim()
    .replace(/^<!doctype[^>]*>/i, '')
    .replace(/^<html[^>]*>/i, '')
    .replace(/<\/html>\s*$/i, '')
    .replace(/^<head\b[^>]*>[\s\S]*?<\/head>/i, '')
    .replace(/^<body\b[^>]*>/i, '')
    .replace(/<\/body>\s*$/i, '')
    .trim()
}

async function savedDesign(pathname) {
  const path = pagePath(pathname)
  const api = new URL('/api/pages', PAYLOAD_ORIGIN)
  api.searchParams.set('where[path][equals]', path)
  api.searchParams.set('limit', '1')
  api.searchParams.set('depth', '0')
  api.searchParams.set('select[editorHtml]', 'true')
  api.searchParams.set('select[editorCss]', 'true')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 2000)
  try {
    const res = await fetch(api, {
      headers: { Accept: 'application/json' },
      signal: ctrl.signal,
    })
    if (!res.ok) return null
    const json = await res.json()
    const doc = json.docs?.[0]
    const html = fragment(doc?.editorHtml)
    if (!html) return null
    const css = typeof doc.editorCss === 'string' ? doc.editorCss : ''
    return { html, css }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function applyDesign(html, design) {
  const main = /<main\b[^>]*\bid=["']content["'][^>]*>[\s\S]*?<\/main>/i
  if (!main.test(html)) return null
  const css = design.css
    ? `<style data-lk-editor>${design.css.replace(/<\/style/gi, '<\\/style')}</style>`
    : ''
  let next = html.replace(main, `${css}${design.html}`)
  return next
}

async function publish(request, env) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } })
  if (!env.REVALIDATE_SECRET || !env.GITHUB_TOKEN || !env.GITHUB_REPO) {
    return new Response('Not configured', { status: 503 })
  }
  const auth = request.headers.get('authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!sameText(token, env.REVALIDATE_SECRET)) return new Response('Invalid secret', { status: 401 })

  let event = {}
  try {
    event = await request.json()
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
  })
  if (!res.ok) return new Response(`GitHub refused the rebuild: ${res.status}`, { status: 502 })
  return new Response('Rebuild started', { status: 202 })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/__payload-publish') return publish(request, env)
    if (!wantsHtml(request, url)) return env.ASSETS.fetch(request)

    const [asset, design] = await Promise.all([env.ASSETS.fetch(request), savedDesign(url.pathname)])
    if (!design || asset.status !== 200) return asset
    const type = asset.headers.get('content-type') || ''
    if (!type.includes('text/html')) return asset

    const html = await asset.text()
    const next = applyDesign(html, design)
    if (!next) return new Response(html, { status: 200, headers: asset.headers })
    const headers = new Headers(asset.headers)
    headers.delete('content-length')
    headers.set('cache-control', 'public, max-age=0, must-revalidate')
    return new Response(next, { status: 200, headers })
  },
}
