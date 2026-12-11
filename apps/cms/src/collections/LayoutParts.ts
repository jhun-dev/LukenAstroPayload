import type { CollectionConfig } from 'payload'
import { revalidateAfterChange, revalidateAfterDelete } from '../hooks/revalidate'

/**
 * Shared chrome: header, footer, body-start, third-party scripts, and popups.
 * Slug matches the old layout story name (header, footer, popup-7326, …).
 */
export const LayoutParts: CollectionConfig = {
  slug: 'layout-parts',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'slug', 'updatedAt'],
  },
  versions: {
    drafts: true,
  },
  access: {
    read: () => true,
  },
  hooks: {
    afterChange: [revalidateAfterChange],
    afterDelete: [revalidateAfterDelete],
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
      admin: { description: 'header, footer, body-start, third-party, or popup-<id>' },
    },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: true,
      index: true,
    },
    {
      name: 'body',
      type: 'json',
      required: true,
      admin: { description: 'Nested block tree rendered into the site chrome' },
    },
    {
      name: 'popupSettings',
      type: 'json',
      admin: { description: 'Popups only: animations, triggers, open selector' },
    },
    {
      name: 'wrappers',
      type: 'json',
      admin: { description: 'Outer shell wrappers around the body' },
    },
  ],
}
