import config from '@payload-config'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { getPayload } from 'payload'
import React from 'react'

import { renderDocument, type Blok } from '../../../../lib/render'
import { EditorClient } from './EditorClient'

const SITE = 'https://luken-astro-payload.luken-digital.workers.dev'

type Args = { params: Promise<{ id: string }> }

export default async function EditorPage({ params }: Args) {
  const { id } = await params
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: await headers() })
  if (!user) redirect(`/admin/login?redirect=${encodeURIComponent(`/editor/${id}`)}`)

  let page: Record<string, any>
  try {
    page = await payload.findByID({
      collection: 'pages',
      id,
      depth: 0,
      overrideAccess: false,
      user,
    })
  } catch {
    notFound()
  }

  const savedHtml = typeof page.editorHtml === 'string' ? page.editorHtml.trim() : ''
  const html = savedHtml
    || renderDocument({
      component: 'page',
      body: (page.body ?? []) as Blok[],
      wrappers: page.wrappers,
    } as Blok)
  const path = typeof page.path === 'string' && page.path.startsWith('/') ? page.path : '/'
  const cssPath = typeof page.css === 'string' ? page.css : ''
  const canvasStyles = cssPath
    ? [cssPath.startsWith('http') ? cssPath : `${SITE}${cssPath.startsWith('/') ? '' : '/'}${cssPath}`]
    : []

  return (
    <EditorClient
      id={String(page.id)}
      title={String(page.title || page.slug || 'Page')}
      html={html}
      css={typeof page.editorCss === 'string' ? page.editorCss : ''}
      project={page.editorProject && typeof page.editorProject === 'object' ? page.editorProject : null}
      canvasStyles={canvasStyles}
      liveUrl={`${SITE}${path}`}
    />
  )
}
