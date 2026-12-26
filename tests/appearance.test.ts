import { describe, expect, it } from 'vitest';
import palette from 'tailwindcss/colors';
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

describe('contraste de botones y textos', () => {
  // 4,5:1 es el mínimo recomendado (WCAG AA) para letra pequeña
  it.each([
    ['#FFFFFF', 'teal-dark'],
    ['#FFFFFF', 'teal-deep'],
    ['teal-deep', 'teal-soft'],
    ['#FFFFFF', 'emerald-dark'],
    ['emerald-dark', 'emerald-soft'],
    ['emerald-dark', 'soft-canvas'],
    ['slate-muted', '#FFFFFF'],
    ['slate-muted', 'soft-canvas'],
    // gray-100 de Tailwind, fondo de «Borrador»
    ['slate-muted', '#F3F4F6'],
  ])('%s sobre %s se lee bien', (text, background) => {
    expect(contrast(colors[text] ?? text, colors[background] ?? background)).toBeGreaterThanOrEqual(4.5);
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

  it('la letra blanca se lee bien sobre los colores de Tailwind', () => {
    const buttons = Object.values(sources)
      .flatMap((text) => text.split('\n'))
      .filter((line) => /[\s'"]text-white(?=[\s'"])/.test(line))
      .flatMap((line) => [...line.matchAll(/[\s'"](?:hover:)?bg-(amber|red)-(\d{3})(?=[\s'"])/g)]);
    expect(buttons.length).toBeGreaterThan(4);
    for (const [, name, shade] of buttons) {
      const color = (palette as unknown as Record<string, Record<string, string>>)[name][shade];
      expect(contrast('#FFFFFF', color), `${name}-${shade}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('teal-dark es para fondos: la letra turquesa usa teal-deep', () => {
    for (const [file, text] of Object.entries(sources)) {
      expect(text, file).not.toMatch(/[\s'"]text-teal-dark(?=[\s'"/])/);
    }
  });

  it('el verde claro solo se usa en iconos y adornos, no en letra ni botones', () => {
    expect(sources['../src/assets/main.css']).toMatch(/\.btn-success \{\s*@apply [^;]*bg-emerald-dark /);
    // Dan color a un icono sin llevar su tamaño (w-…) en la misma línea
    const iconColors = [
      "bg: 'bg-emerald-soft text-emerald-success'",
      '<div class="flex items-center gap-2 text-emerald-success">',
    ];
    const offenders = Object.entries(sources).flatMap(([file, text]) =>
      text
        .split('\n')
        .filter(
          (line) =>
            (/text-emerald-success/.test(line) &&
              !/[\s"]w-[\d.]+\s/.test(line) &&
              !iconColors.some((icon) => line.includes(icon))) ||
            (/(^|[\s'"])bg-emerald-success(?=[\s'"])/.test(line) && line.includes('text-white'))
        )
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
