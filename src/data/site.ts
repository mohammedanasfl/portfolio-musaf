import { url } from '../lib/url';
/**
 * Everything about the person and the site that isn't a project.
 * Change values here; components read from this file.
 */
export const site = {
  name: 'Mohammed Musabbab',
  role: 'Architectural designer',
  city: 'Tenkasi, Tamil Nadu',
  intro: 'Architectural designer in Tenkasi. Facades drawn by hand, then made buildable in Revit.',
  description:
    'Portfolio of Mohammed Musabbab, architectural designer in Tenkasi, Tamil Nadu: sculptural residential, commercial and civic projects from sketch to Revit documentation.',
  email: 'musaruf145@gmail.com',
  phone: '+91 63811 94454',
  phoneHref: 'tel:+916381194454',
  linkedin: 'https://www.linkedin.com/in/mohammed-musaruf-6a6bb5375',
  /** Compressed with tools/compress_pdf.py; Revit sheets blurred (full version in /private-drawings). */
  portfolioPdf: url('/portfolio.pdf'),
  /**
   * Revit sheets are marked confidential in the PDF.
   * 'show' = visible with zoom, 'blur' = blurred with a label, 'hide' = section removed.
   */
  drawingsMode: 'blur' as 'show' | 'blur' | 'hide',
} as const;

export const nav = [
  { label: 'Work', href: url('/#work') },
  { label: 'Process', href: url('/#process') },
  { label: 'About', href: url('/#about') },
  { label: 'Contact', href: url('/#contact') },
];
