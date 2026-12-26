import { describe, expect, it } from 'vitest';
import indexHtml from '../index.html?raw';
// @ts-expect-error La configuración de Tailwind es JavaScript sin tipos
import tailwindConfig from '../tailwind.config.js';

const sources = import.meta.glob<string>(['../src/**/*.vue', '../src/**/*.css'], {
  query: '?raw',
  import: 'default',
  eager: true,
});
const colors: Record<string, string> = tailwindConfig.theme.extend.colors;

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe('contraste de los botones turquesa', () => {
  // 4,5:1 es el mínimo recomendado (WCAG AA) para letra pequeña
  it.each([
    ['#FFFFFF', 'teal-dark'],
    ['#FFFFFF', 'teal-deep'],
    ['teal-deep', 'teal-soft'],
  ])('%s sobre %s se lee bien', (text, background) => {
    expect(contrast(colors[text] ?? text, colors[background])).toBeGreaterThanOrEqual(4.5);
  });

  it('ningún botón lleva letra blanca sobre el turquesa claro', () => {
    expect(sources['../src/assets/main.css']).toContain('.btn-primary');
    expect(Object.keys(sources).length).toBeGreaterThan(5);
    const offenders = Object.entries(sources).flatMap(([file, text]) =>
      text
        .split('\n')
        .filter((line) => /(^|[\s'"])bg-teal-primary(?=[\s'"])/.test(line))
        .filter((line) => line.includes('text-white'))
        .map((line) => `${file}: ${line.trim()}`)
    );
    expect(offenders).toEqual([]);
  });
});

describe('letra incluida en la app', () => {
  it('no se carga nada de Google Fonts', () => {
    for (const text of [indexHtml, ...Object.values(sources)]) {
      expect(text).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    }
  });
});
