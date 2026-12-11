/**
 * Seeds Payload from the Astro app's local content:
 *   apps/web/src/content/stories/pages/*.json
 *   apps/web/src/content/stories/layout/*.json
 *   apps/web/src/content/blog/*.md
 *
 * Usage (from repo root, with apps/cms/.env filled):
 *   npm run seed
 *
 * Existing docs with the same slug are updated. Set SEED_OVERWRITE=0 to skip updates.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CMS_ROOT = path.resolve(__dirname, '..')
const WEB_ROOT = path.resolve(CMS_ROOT, '../web')

// Load env before Payload config is imported (config reads PAYLOAD_SECRET / POSTGRES_URL at init).
dotenv.config({ path: path.join(CMS_ROOT, '.env'), override: true })

const { getPayload } = await import('payload')
const { default: config } = await import('../src/payload.config')

const OVERWRITE = process.env.SEED_OVERWRITE !== '0'

function readJsonDir(dir: string) {
  if (!fs.existsSync(dir)) return [] as { file: string; data: any }[]
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((file) => ({
      file,
      data: JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')),
    }))
}

function parseFrontMatter(raw: string) {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (!m) return { data: {} as Record<string, any>, body: raw }
  const data: Record<string, any> = {}
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':')
    if (i < 0) continue
    const key = line.slice(0, i).trim()
    let val: any = line.slice(i + 1).trim()
    if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1)
    else if (val === 'true' || val === 'false') val = val === 'true'
    else if (/^\[.*\]$/.test(val)) {
      try { val = JSON.parse(val.replace(/(\w+)\s*,/g, '"$1",').replace(/(\w+)\s*]/g, '"$1"')) } catch { /* keep string */ }
    } else if (/^\d+$/.test(val)) val = Number(val)
    data[key] = val
  }
  // categories: ["Digital Marketing"] style from YAML
  const cat = m[1].match(/categories:\s*\[([^\]]*)\]/)
  if (cat) {
    data.categories = cat[1]
      .split(',')
      .map((s) => s.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean)
  }
  return { data, body: m[2].trim() }
}

async function upsert(payload: Awaited<ReturnType<typeof getPayload>>, collection: 'pages' | 'posts' | 'layout-parts', slug: string, data: Record<string, unknown>) {
  const existing = await payload.find({
    collection,
    where: { slug: { equals: slug } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  const ctx = { skipRevalidate: true }
  if (existing.docs[0]) {
    if (!OVERWRITE) {
      console.log(`skip ${collection}/${slug}`)
      return
    }
    await payload.update({
      collection,
      id: existing.docs[0].id,
      data: { ...data, _status: 'published' },
      overrideAccess: true,
      context: ctx,
    })
    console.log(`update ${collection}/${slug}`)
  } else {
    await payload.create({
      collection,
      data: { ...data, _status: 'published' },
      overrideAccess: true,
      context: ctx,
    })
    console.log(`create ${collection}/${slug}`)
  }
}

async function ensureAdmin(payload: Awaited<ReturnType<typeof getPayload>>) {
  const email = process.env.SEED_ADMIN_EMAIL || 'admin@lukendigital.com'
  const password = process.env.SEED_ADMIN_PASSWORD || 'change-me-now'
  const found = await payload.find({
    collection: 'users',
    where: { email: { equals: email } },
    limit: 1,
    overrideAccess: true,
  })
  if (found.docs[0]) {
    console.log(`admin exists: ${email}`)
    return
  }
  await payload.create({
    collection: 'users',
    data: { email, password },
    overrideAccess: true,
  })
  console.log(`created admin: ${email}`)
}

async function main() {
  if (!process.env.POSTGRES_URL && !process.env.DATABASE_URL) {
    throw new Error('POSTGRES_URL (or DATABASE_URL) is required in apps/cms/.env')
  }
  if (!process.env.PAYLOAD_SECRET) throw new Error('PAYLOAD_SECRET is required in apps/cms/.env')
  process.env.POSTGRES_URL ||= process.env.DATABASE_URL || ''

  const payload = await getPayload({ config })
  await ensureAdmin(payload)

  for (const { data: story } of readJsonDir(path.join(WEB_ROOT, 'src/content/stories/pages'))) {
    const c = story.content || {}
    await upsert(payload, 'pages', story.slug, {
      title: c.title || story.name,
      slug: story.slug,
      path: c.path || story.path || `/${story.slug}/`,
      body: c.body ?? [],
      seoTitle: c.seo_title || undefined,
      seoDescription: c.seo_description || undefined,
      seoHead: c.seo_head || undefined,
      publishedAt: c.date || undefined,
      bodyClass: c.body_class || undefined,
      css: c.css || undefined,
      popups: c.popups || undefined,
      searchTitleOnly: !!c.search_title_only,
      wrappers: typeof c.wrappers === 'string' ? JSON.parse(c.wrappers || '[]') : (c.wrappers ?? []),
    })
  }

  for (const { data: story } of readJsonDir(path.join(WEB_ROOT, 'src/content/stories/layout'))) {
    const c = story.content || {}
    let popupSettings = c.popup_settings
    if (typeof popupSettings === 'string') {
      try { popupSettings = JSON.parse(popupSettings) } catch { popupSettings = {} }
    }
    await upsert(payload, 'layout-parts', story.slug, {
      title: c.title || story.name || story.slug,
      slug: story.slug,
      body: c.body ?? [],
      popupSettings: popupSettings || undefined,
      wrappers: typeof c.wrappers === 'string' ? JSON.parse(c.wrappers || '[]') : (c.wrappers ?? []),
    })
  }

  const blogDir = path.join(WEB_ROOT, 'src/content/blog')
  if (fs.existsSync(blogDir)) {
    for (const file of fs.readdirSync(blogDir).filter((f) => f.endsWith('.md'))) {
      const slug = file.replace(/\.md$/, '')
      const { data, body } = parseFrontMatter(fs.readFileSync(path.join(blogDir, file), 'utf8'))
      const cats = Array.isArray(data.categories) ? data.categories.join(', ') : (data.categories || '')
      await upsert(payload, 'posts', slug, {
        title: data.title || slug,
        slug,
        description: data.description || '',
        publishedAt: data.pubDate || new Date().toISOString(),
        updatedAtOverride: data.updatedDate || undefined,
        author: data.author || undefined,
        categories: cats,
        heroImage: data.heroImage || undefined,
        heroAlt: data.heroAlt || undefined,
        contentHtml: body,
        seoTitle: data.seoTitle || undefined,
        wpId: data.wpId || undefined,
      })
    }
  }

  console.log('✓ seed complete')
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
