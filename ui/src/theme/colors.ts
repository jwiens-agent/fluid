/**
 * Fixed colour swatches (E16, 16.13). There is no free colour picker. Each
 * swatch has at least 3:1 WCAG contrast against both canvas backgrounds
 * (see colors.test.ts). Keep CANVAS_BG in step with `--canvas-bg` in index.css.
 */
export const SWATCHES = [
  { name: 'red', value: '#e5484d' },
  { name: 'orange', value: '#ed5f00' },
  { name: 'green', value: '#30a46c' },
  { name: 'teal', value: '#12a594' },
  { name: 'blue', value: '#0090ff' },
  { name: 'indigo', value: '#3e63dd' },
  { name: 'purple', value: '#8e4ec6' },
  { name: 'pink', value: '#d6409f' },
] as const;

export const CANVAS_BG = { light: '#ffffff', dark: '#16171d' } as const;
export const PIPE_DEFAULT = { light: '#1f1f1f', dark: '#ffffff' } as const;

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
