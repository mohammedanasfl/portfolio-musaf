// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// The deploy sets these. GitHub Pages serves a project site from a sub-path
// (https://mohammedanasfl.github.io/portfolio-musaf/); locally and on a custom domain the
// base is "/". Every root link goes through src/lib/url.ts so both work.
const site = process.env.SITE_URL || 'https://mohammedanasfl.github.io';
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  site,
  base,
  integrations: [sitemap()],
});
