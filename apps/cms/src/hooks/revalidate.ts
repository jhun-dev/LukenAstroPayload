import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

/**
 * After publish/unpublish/delete, ping the Cloudflare Worker so GitHub Actions rebuilds the Astro site.
 * Set REVALIDATE_URL (e.g. https://your-worker.workers.dev/__payload-publish) and REVALIDATE_SECRET.
 */
async function notify(doc: { slug?: string | null }, operation: string) {
  const url = process.env.REVALIDATE_URL
  const secret = process.env.REVALIDATE_SECRET
  if (!url || !secret) return

  try {
    await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        operation,
        slug: doc?.slug ?? null,
        at: new Date().toISOString(),
      }),
    })
  } catch (err) {
    console.error('[revalidate] failed to notify site rebuild', err)
  }
}

export const revalidateAfterChange: CollectionAfterChangeHook = async ({ doc, previousDoc, req }) => {
  // Only fire for real publishes (not every autosave of a draft)
  const becamePublished = doc?._status === 'published' && previousDoc?._status !== 'published'
  const publishedEdit = doc?._status === 'published' && previousDoc?._status === 'published'
  const unpublished = previousDoc?._status === 'published' && doc?._status !== 'published'
  if (!becamePublished && !publishedEdit && !unpublished) return doc
  if (req?.context?.skipRevalidate) return doc
  await notify(doc, becamePublished ? 'published' : unpublished ? 'unpublished' : 'updated')
  return doc
}

export const revalidateAfterDelete: CollectionAfterDeleteHook = async ({ doc, req }) => {
  if (req?.context?.skipRevalidate) return doc
  if (doc?._status === 'published') await notify(doc, 'deleted')
  return doc
}
