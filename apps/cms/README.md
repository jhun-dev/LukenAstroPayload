# @luken/cms

Payload 3 CMS for Luken Digital. Hosted on **Vercel**, database on **Neon**.

```bash
cp .env.example .env   # POSTGRES_URL + PAYLOAD_SECRET
npm run dev            # from repo root: npm run dev:cms
npm run seed           # import content from apps/web
```

Admin: http://localhost:3000/admin

Vercel: set project Root Directory to `apps/cms`.
