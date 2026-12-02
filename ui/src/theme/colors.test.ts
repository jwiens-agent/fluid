import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CANVAS_BG, PIPE_DEFAULT, SWATCHES, contrast } from './colors';

describe('swatches', () => {
  it('has 8 named colours', () => {
    expect(SWATCHES).toHaveLength(8);
  });
  for (const mode of ['light', 'dark'] as const) {
    for (const s of SWATCHES) {
      it(`${s.name} has >= 3:1 contrast on the ${mode} canvas`, () => {
        expect(contrast(s.value, CANVAS_BG[mode])).toBeGreaterThanOrEqual(3);
      });
    }
  }
  it('contrast helper is correct for black on white', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });
});

describe('index.css theme variables', () => {
  const css = readFileSync(resolve(__dirname, '../index.css'), 'utf8');
  const block = (sel: string) => {
    const m = css.match(new RegExp(`${sel.replace(/[[\]"]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
    return m ? m[1] : '';
  };
  it('--pipe-default is #ffffff in dark and #1f1f1f in light', () => {
    expect(block(':root')).toMatch(/--pipe-default:\s*#1f1f1f/);
    expect(block(":root[data-theme='dark']")).toMatch(/--pipe-default:\s*#ffffff/);
    expect(PIPE_DEFAULT).toEqual({ light: '#1f1f1f', dark: '#ffffff' });
  });
  it('--canvas-bg matches CANVAS_BG', () => {
    expect(block(':root')).toContain(`--canvas-bg: ${CANVAS_BG.light}`);
    expect(block(":root[data-theme='dark']")).toContain(`--canvas-bg: ${CANVAS_BG.dark}`);
  });
  it('other CSS files contain no hard-coded colours', () => {
    for (const f of ['../App.css', '../canvas/canvas.css', '../results/results.css', '../inspector/inspector.css']) {
      const src = readFileSync(resolve(__dirname, f), 'utf8');
      expect(src, f).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    }
  });
});
