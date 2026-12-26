import { test as base, expect, type Locator, type Page } from '@playwright/test';

export { expect };

export const TODAY = '2026-12-10';
const FORM = 'https://docs.google.com/forms/d/e/FORMULARIO-INVENTADO/viewform';

/** Direcciones de formulario que la app ha intentado abrir. Nunca salen del ordenador. */
type OpenedForms = URL[];

export const test = base.extend<{ openedForms: OpenedForms }>({
  openedForms: [
    async ({ context, page, baseURL }, use) => {
      const openedForms: OpenedForms = [];
      const unexpected: string[] = [];
      const appOrigin = new URL(baseURL!).origin;

      await context.route(
        (url) => url.origin !== appOrigin,
        async (route) => {
          const request = route.request();
          if (request.method() === 'GET' && request.url().startsWith(FORM)) {
            openedForms.push(new URL(request.url()));
            await route.fulfill({ contentType: 'text/html', body: 'Formulario simulado' });
            return;
          }
          unexpected.push(`${request.method()} ${request.url()}`);
          await route.abort();
        }
      );
      page.on('pageerror', (error) => unexpected.push(`Error en la página: ${error.message}`));
      await context.clock.setFixedTime(new Date(`${TODAY}T12:00:00+01:00`));

      await use(openedForms);
      expect(unexpected, 'conexiones externas o errores inesperados').toEqual([]);
    },
    { auto: true },
  ],
});

export type DayTimes = Record<'Despertar' | 'Primera ingesta' | 'Última ingesta' | 'Dormir', string>;
export const FULL_DAY: DayTimes = {
  Despertar: '07:30',
  'Primera ingesta': '09:00',
  'Última ingesta': '20:00',
  Dormir: '23:30',
};

export async function openTab(page: Page, name: 'Hoy' | 'Historial' | 'Estadísticas' | 'Ajustes') {
  await page.getByRole('navigation').getByRole('button', { name }).click();
}

/** Tarjeta de una hora en Hoy. */
export function timeCard(page: Page, title: keyof DayTimes): Locator {
  return page
    .getByRole('region', { name: 'Hitos diarios' })
    .locator('.health-card')
    .filter({ has: page.getByRole('heading', { name: title }) });
}

export async function setTime(page: Page, title: keyof DayTimes, time: string) {
  await timeCard(page, title).getByLabel(`Hora de ${title}`, { exact: true }).fill(time);
  await expect(timeCard(page, title)).toContainText(time);
}

export async function fillDay(page: Page, times: DayTimes = FULL_DAY) {
  for (const [title, time] of Object.entries(times)) {
    await setTime(page, title as keyof DayTimes, time);
  }
}

export async function expectDay(page: Page, times: DayTimes = FULL_DAY) {
  for (const [title, time] of Object.entries(times)) {
    await expect(timeCard(page, title as keyof DayTimes)).toContainText(time);
  }
}

export async function saveFormUrl(page: Page) {
  await openTab(page, 'Ajustes');
  await page.getByLabel('Enlace de tu formulario').fill(`${FORM}?usp=sf_link`);
  await page.getByRole('button', { name: 'Guardar enlace' }).click();
  await expect(page.getByText('guardado correctamente')).toBeVisible();
  await openTab(page, 'Hoy');
}
