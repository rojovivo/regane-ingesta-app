import { describe, expect, it } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import changelogText from '../CHANGELOG.md?raw';
import packageLock from '../package-lock.json';
import AboutCard from '@/components/AboutCard.vue';
import { clearErrorLogs, getAllErrorLogs } from '@/db';
import { APP_VERSION, RELEASES } from '@/services/appVersion';
import { logAppError } from '@/services/errorLogger';
import { isRealDate } from '@/services/timeUtils';

const lines = changelogText.split(/\r?\n/);
const toNumber = (version: string) =>
  version.split('.').reduce((total, part) => total * 1000 + Number(part), 0);

describe('CHANGELOG.md', () => {
  it('la versión de package.json es la primera del changelog', () => {
    expect(RELEASES[0].version).toBe(APP_VERSION);
    expect(packageLock.version).toBe(APP_VERSION);
  });

  it('todas las líneas se entienden: ninguna versión ni cambio se queda fuera', () => {
    expect(RELEASES).toHaveLength(lines.filter((line) => line.startsWith('##')).length);
    expect(RELEASES.flatMap((release) => release.changes)).toHaveLength(
      lines.filter((line) => /^\s*[-*]/.test(line)).length
    );
  });

  it('cada versión tiene cambios y fecha real, de la más nueva a la más antigua', () => {
    RELEASES.forEach((release, index) => {
      expect(release.changes.length, release.version).toBeGreaterThan(0);
      expect(isRealDate(release.date), release.version).toBe(true);
      const older = RELEASES[index + 1];
      if (!older) return;
      expect(toNumber(release.version)).toBeGreaterThan(toNumber(older.version));
      expect(release.date >= older.date, release.version).toBe(true);
    });
  });
});

describe('versión en la app', () => {
  it('Ajustes muestra la versión y, al desplegar, las novedades', async () => {
    const wrapper = mount(AboutCard);
    expect(wrapper.text()).toContain(`Versión ${APP_VERSION}`);
    expect(wrapper.text()).not.toContain(RELEASES[0].changes[0]);
    await wrapper.find('button').trigger('click');
    for (const release of RELEASES) expect(wrapper.text()).toContain(release.changes[0]);
  });

  it('cada error guardado lleva la versión en la que ocurrió', async () => {
    await clearErrorLogs();
    await logAppError({ source: 'test', error: 'fallo', level: 'warn' });
    await flushPromises();
    expect((await getAllErrorLogs())[0]).toMatchObject({
      message: 'fallo',
      appVersion: APP_VERSION,
    });
  });
});
