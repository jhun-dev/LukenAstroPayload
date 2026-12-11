'use client'

import type { Editor } from 'grapesjs'
import React, { useEffect, useRef, useState } from 'react'
import 'grapesjs/dist/css/grapes.min.css'
import './editor.css'

type Project = Record<string, unknown>
type Plugin = (editor: Editor) => void

/** grapesjs-preset-webpage ships a CJS bundle whose default export is nested. */
function resolvePlugin(mod: unknown): Plugin {
  let cur: unknown = mod
  for (let i = 0; i < 4 && cur && typeof cur === 'object'; i++) {
    const next = (cur as { default?: unknown }).default
    if (typeof next === 'function') return next as Plugin
    cur = next
  }
  if (typeof mod === 'function') return mod as Plugin
  throw new Error('GrapesJS webpage preset did not load')
}

type Props = {
  id: string
  title: string
  html: string
  css: string
  project: Project | null
  canvasStyles: string[]
  liveUrl: string
}

export function EditorClient({ id, title, html, css, project, canvasStyles, liveUrl }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const editorRef = useRef<Editor | null>(null)
  const [status, setStatus] = useState('Loading editor…')

  useEffect(() => {
    let cancelled = false
    const hostEl = host.current
    ;(async () => {
      const grapesjs = (await import('grapesjs')).default
      const preset = resolvePlugin(await import('grapesjs-preset-webpage'))
      if (cancelled || !hostEl) return
      const editor = grapesjs.init({
        container: hostEl,
        height: '100%',
        width: 'auto',
        fromElement: false,
        storageManager: false,
        noticeOnUnload: false,
        plugins: [preset],
        canvas: { styles: canvasStyles },
      })
      if (project && Object.keys(project).length > 0) {
        editor.loadProjectData(project)
      } else {
        editor.setComponents(html || '<section><h1>New section</h1><p>Start designing this page.</p></section>')
        if (css) editor.setStyle(css)
      }
      editorRef.current = editor
      if (!cancelled) setStatus('')
    })().catch((err) => {
      console.error(err)
      if (!cancelled) setStatus('The visual editor failed to load.')
    })
    return () => {
      cancelled = true
      editorRef.current?.destroy()
      editorRef.current = null
    }
  }, [id, html, css, project, canvasStyles])

  async function save() {
    const editor = editorRef.current
    if (!editor) return
    setStatus('Saving…')
    const res = await fetch('/api/editor/save', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        id,
        editorHtml: editor.getHtml(),
        editorCss: editor.getCss() ?? '',
        editorProject: editor.getProjectData(),
      }),
    })
    setStatus(res.ok ? 'Saved. Refresh the live page to see it.' : 'Save failed')
  }

  return (
    <div className="lk-editor">
      <header className="lk-editor-bar">
        <a href="/admin/collections/pages">Pages</a>
        <strong>{title}</strong>
        <a href={liveUrl} target="_blank" rel="noreferrer">Live page</a>
        <button type="button" onClick={save}>Save</button>
        <span>{status}</span>
      </header>
      <div ref={host} className="lk-editor-canvas" />
    </div>
  )
}
