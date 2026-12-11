# LukenAstroPayload

Luken Digital site rebuilt as **Astro + Payload CMS + Neon + Cloudflare**.

| App | Path | Host |
| --- | --- | --- |
| Public site | `apps/web` | Cloudflare Worker (static Astro) |
| CMS | `apps/cms` | Vercel (Payload 3 + Neon Postgres) |

The **Elementor look is ported** from [luken-digital](https://github.com/jhun-dev/luken-digital): same HTML/CSS/images, same URLs. Storyblok is replaced by Payload; local JSON/Markdown remain as a build fallback and as the seed source.

## Quick start

```bash
npm install

# Site only (uses local stories — no CMS required)
npm run dev:web          # http://localhost:4321

# CMS (needs Neon + .env — see apps/cms/.env.example)
cp apps/cms/.env.example apps/cms/.env
# fill POSTGRES_URL + PAYLOAD_SECRET
npm run dev:cms          # http://localhost:3000/admin
npm run seed             # import pages/posts/layout from apps/web content
```

Then point the site at Payload:

```bash
cp apps/web/.env.example apps/web/.env
# PAYLOAD_URL=http://localhost:3000
npm run dev:web
```

## Content model

| Collection | Purpose |
| --- | --- |
| `pages` | Marketing pages (`body` = nested Elementor block tree) |
| `posts` | Blog posts (`contentHtml` + SEO fields) |
| `layout-parts` | header, footer, popups, third-party scripts |
| `media` | Optional uploads (site images mostly live in `apps/web/public`) |
| `users` | CMS auth |

Astro reads published docs from Payload REST (`/api/pages`, `/api/posts`, `/api/layout-parts`). If `PAYLOAD_URL` is empty, it builds from `apps/web/src/content/stories/` and `apps/web/src/content/blog/`.

## Deploy

### 1. Neon

Create a Neon project and copy the **pooled** connection string into `POSTGRES_URL`.

### 2. Payload on Vercel

1. Import this GitHub repo into Vercel.
2. Set **Root Directory** to `apps/cms`.
3. Env vars: `POSTGRES_URL`, `PAYLOAD_SECRET`, `PAYLOAD_PUBLIC_SERVER_URL`, `NEXT_PUBLIC_SERVER_URL` (both = your Vercel URL).
4. Optional rebuild hook: `REVALIDATE_URL` = `https://<cloudflare-worker>/__payload-publish`, `REVALIDATE_SECRET` = shared secret.
5. Deploy, open `/admin`, then run seed locally against production DB **or** seed before first deploy.

### 3. Astro on Cloudflare

1. Create a Worker named `luken-astro-payload` (or change `apps/web/wrangler.jsonc`).
2. GitHub Actions secrets: `PAYLOAD_URL`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (optional `PAYLOAD_API_KEY`, variable `PUBLIC_FORM_ENDPOINT`).
3. Worker secrets: `REVALIDATE_SECRET`, `GITHUB_TOKEN` (repo dispatch Contents: read/write).
4. Push to `main` or publish in Payload → webhook → rebuild.

## Monorepo scripts

| Command | What |
| --- | --- |
| `npm run dev:web` | Astro site |
| `npm run dev:cms` | Payload admin |
| `npm run build:web` | Static site → `apps/web/dist` |
| `npm run build:cms` | Next/Payload production build |
| `npm run seed` | Import local stories/posts into Payload |
| `npm run deploy:web` | `wrangler deploy` for the site |

## Notes

- Nested page bodies stay as JSON trees so the visual markup matches the old site. Editors change title/SEO/copy fields in admin; deep layout edits are advanced JSON for now.
- Images under `apps/web/public/wp-content` are served by Cloudflare with the site (not through Payload).
- The previous Storyblok Visual Editor preview Worker is not ported yet; Payload live preview can be added later.
