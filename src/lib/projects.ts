import { getCollection, type CollectionEntry } from 'astro:content';

export type Project = CollectionEntry<'projects'>;

const byOrder = (a: Project, b: Project) => a.data.order - b.data.order;

/** The five main projects, in the order the homepage stacks them. */
export async function getFeatured(): Promise<Project[]> {
  return (await getCollection('projects', (p) => p.data.featured)).sort(byOrder);
}

/** Projects with a single image: shown small, opened in the lightbox. */
export async function getOthers(): Promise<Project[]> {
  return (await getCollection('projects', (p) => !p.data.featured)).sort(byOrder);
}

/** Title-block rows: facts read as a table, never as a dotted meta string. */
export function factRows(p: Project) {
  return [
    { label: 'Type', value: p.data.type },
    { label: 'Location', value: p.data.location },
    { label: 'Site area', value: p.data.siteArea },
    { label: 'Built area', value: p.data.builtArea },
    { label: 'Year', value: String(p.data.year) },
  ];
}

/** Shared view-transition name: the sheet image becomes the project page hero. */
export const coverTransition = (p: Project) => `cover-${p.id}`;
