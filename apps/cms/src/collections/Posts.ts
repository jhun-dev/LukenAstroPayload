import type { CollectionConfig } from 'payload'
import { revalidateAfterChange, revalidateAfterDelete } from '../hooks/revalidate'

export const Posts: CollectionConfig = {
  slug: 'posts',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'slug', 'publishedAt', 'updatedAt'],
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
    { name: 'title', type: 'text', required: true },
    {
      name: 'slug',
      type: 'text',
      required: true,
      unique: true,
      index: true,
      admin: { description: 'Public URL slug, e.g. responsive-websites → /responsive-websites/' },
    },
    { name: 'description', type: 'textarea' },
    { name: 'publishedAt', type: 'date', required: true },
    { name: 'updatedAtOverride', type: 'date', admin: { description: 'Optional updated date for SEO' } },
    { name: 'author', type: 'text' },
    {
      name: 'categories',
      type: 'text',
      admin: { description: 'Comma-separated, e.g. Digital Marketing, SEO' },
    },
    { name: 'heroImage', type: 'text', admin: { description: 'Public path, e.g. /wp-content/uploads/…' } },
    { name: 'heroAlt', type: 'text' },
    {
      name: 'contentHtml',
      type: 'textarea',
      admin: {
        description: 'Post body as HTML (migrated WordPress markup, or HTML from the rich-text editor)',
      },
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: 'SEO',
          fields: [
            { name: 'seoTitle', type: 'text' },
            {
              name: 'seoHead',
              type: 'textarea',
              admin: { description: 'Migrated Rank Math head tags; leave empty for new posts' },
            },
          ],
        },
        {
          label: 'Advanced',
          fields: [
            { name: 'wpId', type: 'number' },
            { name: 'bodyClass', type: 'textarea' },
            { name: 'css', type: 'text' },
          ],
        },
      ],
    },
  ],
}
