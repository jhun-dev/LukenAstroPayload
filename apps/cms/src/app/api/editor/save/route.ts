import config from '@payload-config'
import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { getPayload } from 'payload'

export async function POST(req: Request) {
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  if (!user) return NextResponse.json({ error: 'Sign in to the CMS first.' }, { status: 401 })

  const body = await req.json().catch(() => null) as {
    id?: string
    editorHtml?: string
    editorCss?: string
    editorProject?: unknown
  } | null
  if (!body?.id) return NextResponse.json({ error: 'Missing page id.' }, { status: 400 })

  await payload.update({
    collection: 'pages',
    id: body.id,
    data: {
      editorHtml: String(body.editorHtml ?? ''),
      editorCss: String(body.editorCss ?? ''),
      editorProject: body.editorProject && typeof body.editorProject === 'object' ? body.editorProject : {},
      _status: 'published',
    },
    user,
    overrideAccess: false,
  })

  return NextResponse.json({ ok: true })
}
