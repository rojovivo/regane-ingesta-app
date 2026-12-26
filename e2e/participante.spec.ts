import { readFile } from 'node:fs/promises';
import { expect, expectDay, fillDay, openTab, saveFormUrl, setTime, test, timeCard, TODAY } from './app';

test('lo anotado en el día sigue ahí al recargar', { tag: '@iphone' }, async ({ page }) => {
  await page.goto('./');
  await fillDay(page);
  await timeCard(page, 'Primera ingesta').getByRole('button', { name: 'Ahora' }).click();
  await expect(timeCard(page, 'Primera ingesta')).toContainText('12:00');
  await page.locator('#weight-kg-input').fill('98,4');
  await page.locator('#daily-notes-input').fill('cena familiar');

  // Al salir de Hoy se guarda lo escrito; Historial enseña lo que ya está en la base de datos
  await openTab(page, 'Historial');
  await expect(page.getByRole('article')).toContainText('98.4 kg');
  await expect(page.getByRole('article')).toContainText('cena familiar');

  await page.reload();
  await expectDay(page, {
    Despertar: '07:30',
    'Primera ingesta': '12:00',
    'Última ingesta': '20:00',
    Dormir: '23:30',
  });
  await expect(page.locator('#weight-kg-input')).toHaveValue('98.4');
  await expect(page.locator('#daily-notes-input')).toHaveValue('cena familiar');
});

test(
  'el formulario se abre con los datos del día y se confirma el envío',
  { tag: '@iphone' },
  async ({ page, openedForms }) => {
    await page.goto('./');
    await saveFormUrl(page);
    await fillDay(page);
    await page.locator('#daily-notes-input').fill('viaje');
    await page.getByRole('button', { name: 'Enviar a Google Forms' }).click();

    await expect.poll(() => openedForms.length).toBe(1);
    expect(Object.fromEntries(openedForms[0].searchParams)).toEqual({
      usp: 'pp_url',
      'entry.451678632': TODAY,
      'entry.1911435488': '07:30',
      'entry.610916003': '09:00',
      'entry.1301715307': '20:00',
      'entry.2038695758': '23:30',
      'entry.1138439840': 'viaje',
    });

    await page.getByRole('button', { name: 'Ya lo he enviado' }).click();
    await expect(page.getByText('Día marcado como enviado')).toBeVisible();
    await openTab(page, 'Historial');
    await expect(page.getByRole('article')).toContainText('Enviado el 10 dic 2026');
  }
);

test('un día cambiado después de enviarlo se puede reenviar', async ({ page, openedForms }) => {
  await page.goto('./');
  await saveFormUrl(page);
  await fillDay(page);
  await page.getByRole('button', { name: 'Enviar a Google Forms' }).click();
  await page.getByRole('button', { name: 'Ya lo he enviado' }).click();

  await setTime(page, 'Última ingesta', '21:15');
  await expect(page.getByText('Has cambiado este día después de enviarlo')).toBeVisible();
  await page.getByRole('button', { name: 'Reenviar cambios' }).click();
  await page.getByRole('button', { name: 'Abrir de nuevo' }).click();

  await expect.poll(() => openedForms.length).toBe(2);
  expect(openedForms[1].searchParams.get('entry.1301715307')).toBe('21:15');
  await page.getByRole('button', { name: 'Ya lo he enviado' }).click();
  await expect(page.getByText('Día marcado como enviado')).toBeVisible();
  await expect(page.getByText('Has cambiado este día después de enviarlo')).toBeHidden();
});

test('una copia recupera los registros borrados', { tag: '@iphone' }, async ({ page }) => {
  await page.goto('./');
  await fillDay(page);
  await openTab(page, 'Ajustes');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Guardar copia' }).click();
  const backup = await readFile(await (await downloading).path());

  await page.getByRole('button', { name: 'Borrar toda la base de datos' }).click();
  await page.getByRole('button', { name: 'Sí, borrar todo' }).click();
  await expect(page.getByText('Base de datos vaciada por completo')).toBeVisible();
  await openTab(page, 'Hoy');
  await expect(timeCard(page, 'Despertar')).toContainText('--:--');

  await openTab(page, 'Ajustes');
  await page
    .getByLabel('Restaurar copia')
    .setInputFiles({ name: 'copia.json', mimeType: 'application/json', buffer: backup });
  await expect(page.getByText('Restaurados 1 registro(s) correctamente')).toBeVisible();
  await openTab(page, 'Hoy');
  await expectDay(page);
});

test('la app se abre y guarda sin internet', async ({ page, context }) => {
  await page.goto('./');
  // La primera visita descarga la app entera; hasta entonces no puede abrirse sin conexión
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await context.setOffline(true);

  await page.reload();
  await expect(page.getByText('Offline', { exact: true })).toBeVisible();
  await fillDay(page);
  await page.reload();
  await expectDay(page);
});
