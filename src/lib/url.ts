/**
 * Prefix a root path ("/work/arun/") with the site's base path. Locally and on a custom domain
 * the base is "/", so this changes nothing; on GitHub Pages it adds "/portfolio-musaf".
 */
const base = import.meta.env.BASE_URL.replace(/\/$/, '');

export const url = (path: string) => `${base}${path}`;
