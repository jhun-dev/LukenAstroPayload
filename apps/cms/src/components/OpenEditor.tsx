'use client'

import { useDocumentInfo } from '@payloadcms/ui'
import React from 'react'

/** Link from a page in the Payload admin to the full-screen GrapesJS editor. */
export function OpenEditor() {
  const { id } = useDocumentInfo()
  if (!id) {
    return <p>Save this page once, then you can open the visual editor.</p>
  }
  return (
    <p>
      <a href={`/editor/${id}`} target="_blank" rel="noreferrer">
        Open visual editor
      </a>
    </p>
  )
}
