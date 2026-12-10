import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const projects = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/projects' }),
  schema: ({ image }) => {
    const picture = z.object({ src: image(), alt: z.string() });
    return z.object({
      title: z.string(),
      /** Selected work shows featured projects in this order. */
      order: z.number(),
      featured: z.boolean(),
      type: z.string(),
      location: z.string(),
      siteArea: z.string(),
      builtArea: z.string(),
      year: z.number(),
      /** One sentence used on the homepage sheet. */
      summary: z.string(),
      concept: z.string().optional(),
      form: z.string().optional(),
      interior: z.string().optional(),
      areas: z.array(z.object({ label: z.string(), value: z.string() })).default([]),
      cover: picture,
      sketch: picture.optional(),
      plan: picture.optional(),
      model: picture.optional(),
      interiors: z.array(picture).default([]),
      /** Extra exterior views besides the cover (design options, other angles). */
      exteriors: z.array(picture).default([]),
    });
  },
});

export const collections = { projects };
