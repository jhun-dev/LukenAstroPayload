import type { CollectionConfig } from 'payload'
import { revalidateAfterChange, revalidateAfterDelete } from '../hooks/revalidate'

/**
 * Marketing pages. `body` keeps the Elementor-faithful nested block tree
 * (section → column → widgets) so Astro can render the existing look.
 */
export const Pages: CollectionConfig = {
  slug: 'pages',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'slug', 'path', 'updatedAt'],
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
      admin: { description: 'Story slug, e.g. about-us or home' },
    },
    {
      name: 'path',
      type: 'text',
      required: true,
      admin: { description: 'Public URL path, e.g. /about-us/ (home is /)' },
    },
    {
      name: 'visualEditor',
      type: 'ui',
      admin: {
        components: {
          Field: '@/components/OpenEditor#OpenEditor',
        },
      },
    },
    {
      name: 'body',
      type: 'json',
      required: true,
      admin: {
        description:
          'Nested layout used until a GrapesJS design is saved. After that, the visual editor HTML is what the site renders.',
      },
    },
    {
      name: 'editorHtml',
      type: 'textarea',
      admin: { hidden: true, description: 'HTML saved by the GrapesJS editor. Empty keeps the original layout.' },
    },
    {
      name: 'editorCss',
      type: 'textarea',
      admin: { hidden: true, description: 'CSS saved by the GrapesJS editor.' },
    },
    {
      name: 'editorProject',
      type: 'json',
      admin: { hidden: true, description: 'GrapesJS project data so the visual editor reopens the same canvas.' },
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: 'SEO',
          fields: [
            { name: 'seoTitle', type: 'text', admin: { description: 'Overrides <title> / og:title when set' } },
            { name: 'seoDescription', type: 'textarea' },
            {
              name: 'seoHead',
              type: 'textarea',
              admin: { description: 'Full <head> tags from the migration (title, meta, JSON-LD)' },
            },
            { name: 'publishedAt', type: 'date' },
          ],
        },
        {
          label: 'Advanced',
          fields: [
            { name: 'bodyClass', type: 'textarea' },
            {
              name: 'css',
              type: 'text',
              admin: { description: 'Page stylesheet under /wp-css/, e.g. /wp-css/….css' },
            },
            {
              name: 'popups',
              type: 'text',
              admin: { description: 'Comma-separated popup ids used on this page' },
            },
            { name: 'searchTitleOnly', type: 'checkbox', defaultValue: false },
            {
              name: 'wrappers',
              type: 'json',
              admin: { description: '<main> / page shell wrappers around the sections' },
            },
          ],
        },
      ],
    },
  ],
}
