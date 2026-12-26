import type { Page } from '@playwright/test';
import { expect, openTab, saveFormUrl, setTime, test } from './app';

const pad = (n: number) => String(n).padStart(2, '0');
/** Un mes con días enviados, pendientes, a medias y sin anotar. */
const MONTH = Array.from({ length: 30 }, (_, i) => {
  const [month, day] = i < 10 ? [12, 10 - i] : [11, 40 - i];
  const sent = i % 5 !== 0;
  return {
    date: `2026-${month}-${pad(day)}`,
    wakeUpTime: '07:30',
    firstMealTime: '10:48',
    lastMealTime: i === 0 ? '00:30' : '20:58',
    sleepTime: i === 5 ? undefined : '01:30',
    weightKg: 98.4 + i / 10,
    syncStatus: sent ? 'sent' : 'ready',
    sentAt: sent ? `2026-${month}-${pad(day)}T23:00:00.000Z` : undefined,
  };
}).filter((_, i) => i !== 7);

/** Textos recortados y elementos que se salen de su tarjeta o de la pantalla. */
function findLayoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const name = (el: Element) =>
      (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '').trim().slice(0, 40) ||
      el.tagName.toLowerCase();

    if (document.documentElement.scrollWidth > window.innerWidth) {
      problems.push('la página se desplaza a lo ancho');
    }
    for (const el of document.querySelectorAll<HTMLElement>('header *, main *, nav *')) {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height || el.closest('svg svg, canvas')) continue;
      const clipsText = getComputedStyle(el).overflowX === 'hidden' && el.innerText?.trim();
      if (clipsText && el.scrollWidth > el.clientWidth + 1) problems.push(`cortado: ${name(el)}`);

      const container = el.parentElement?.closest('.health-card, nav, header');
      const limits = container?.getBoundingClientRect() ?? { left: 0, right: window.innerWidth };
      if (box.right > limits.right + 1 || box.left < limits.left - 1) {
        problems.push(`fuera de su sitio: ${name(el)}`);
      }
    }
    return problems;
  });
}

for (const width of [320, 360, 390]) {
  test(`a ${width} px nada se corta ni se sale`, { tag: '@iphone' }, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    const check = async (screen: string) =>
      expect.soft(await findLayoutProblems(page), screen).toEqual([]);

    await page.goto('./');
    await expect(page.getByRole('heading', { name: 'Despertar' })).toBeVisible();
    await page.evaluate(async () => void (await document.fonts.ready));
    await check('Hoy sin anotar');

    await saveFormUrl(page);
    await openTab(page, 'Ajustes');
    await page.getByLabel('Restaurar copia').setInputFiles({
      name: 'copia.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(MONTH)),
    });
    await expect(page.getByText('Restaurados 29 registro(s)')).toBeVisible();
    await check('Ajustes');

    await openTab(page, 'Hoy');
    await expect(page.getByText('+1d', { exact: true })).toHaveCount(2);
    await check('Hoy, con horas de madrugada');
    await setTime(page, 'Última ingesta', '09:45');
    await expect(page.getByRole('button', { name: 'Usar 21:45' })).toBeVisible();
    await check('Hoy, con aviso de errata');

    await openTab(page, 'Historial');
    await expect(page.getByRole('article').first()).toBeVisible();
    await check('Historial');

    await openTab(page, 'Estadísticas');
    await expect(page.getByText('Resumen mensual automático')).toBeVisible();
    await check('Estadísticas');
  });
}
