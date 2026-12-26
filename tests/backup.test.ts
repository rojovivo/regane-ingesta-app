import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import BackupReminder from '@/components/BackupReminder.vue';
import { useReganeStore } from '@/composables/useReganeStore';
import { getAllDailyLogs, getBackupState, getDailyLog, saveDailyLog } from '@/db';
import { describeRestoreConflict, getBackupReminder, parseBackup } from '@/services/backup';
import { downloadFile } from '@/services/downloadFile';
import type { DailyLog } from '@/types/regane';
import SettingsView from '@/views/SettingsView.vue';

vi.mock('@/services/downloadFile', () => ({ downloadFile: vi.fn() }));

const DATE = '2026-12-01';
const FULL_DAY: DailyLog = {
  date: DATE,
  wakeUpTime: '07:30',
  firstMealTime: '09:00',
  lastMealTime: '20:00',
  sleepTime: '23:30',
  weightKg: 80.5,
  weightTimestamp: '07:31:00',
  notes: 'viaje',
  syncStatus: 'sent',
  sentAt: '2026-12-01T22:00:00.000Z',
  createdAt: '2026-12-01T07:30:00.000Z',
  updatedAt: '2026-12-01T22:00:00.000Z',
};
const parse = (...items: unknown[]) => parseBackup(JSON.stringify(items));

describe('leer una copia', () => {
  it('conserva intacto un registro válido', () => {
    expect(parse(FULL_DAY)).toEqual({ logs: [FULL_DAY], issues: [] });
  });

  it('descarta solo el dato imposible y avisa', () => {
    const { logs, issues } = parse({ ...FULL_DAY, wakeUpTime: '29:99', weightKg: 900 });
    expect(logs[0]).toMatchObject({ lastMealTime: '20:00', notes: 'viaje' });
    expect(logs[0].wakeUpTime).toBeUndefined();
    expect(logs[0].weightKg).toBeUndefined();
    expect(logs[0].weightTimestamp).toBeUndefined();
    expect(issues).toEqual([`${DATE}: despertar (29:99)`, `${DATE}: peso (900)`]);
  });

  it('un día enviado que pierde un dato del estudio queda por reenviar', () => {
    expect(parse({ ...FULL_DAY, sleepTime: '24:00' }).logs[0].syncStatus).toBe('modified');
    expect(parse({ ...FULL_DAY, weightKg: 'x' }).logs[0].syncStatus).toBe('sent');
  });

  it.each(['2026-02-31', '01/12/2026', '', 20261201, undefined])(
    'descarta un registro con fecha %s',
    (date) => {
      const { logs, issues } = parse({ ...FULL_DAY, date }, FULL_DAY);
      expect(logs).toEqual([FULL_DAY]);
      expect(issues).toHaveLength(1);
    }
  );

  it('completa lo que falta en copias incompletas', () => {
    const { logs, issues } = parse({ date: DATE, wakeUpTime: '7:05', syncStatus: 'otro' }, null);
    expect(logs[0]).toMatchObject({ wakeUpTime: '07:05', syncStatus: 'draft' });
    expect(Date.parse(logs[0].createdAt)).not.toBeNaN();
    // Sin inventar una fecha: pasaría por más reciente que los datos de la app
    expect(logs[0].updatedAt).toBe('');
    expect(issues).toHaveLength(1);
  });

  it('rechaza un archivo que no es una copia', () => {
    expect(() => parseBackup('{"a":1}')).toThrow();
    expect(() => parseBackup('no es json')).toThrow();
  });
});

describe('explicar qué cambiaría', () => {
  it('compara horas y peso, y resume el resto', () => {
    const changes = [
      { field: 'lastMealTime', current: '21:30', restored: '20:00' },
      { field: 'sleepTime', restored: '23:30' },
      { field: 'notes', current: 'a', restored: 'b' },
      { field: 'weightKg', current: 82, restored: 80.5 },
      { field: 'weightTimestamp', current: '07:00:00', restored: '08:00:00' },
      { field: 'syncStatus', current: 'sent', restored: 'modified' },
      { field: 'sentAt', current: 'x', restored: 'y' },
    ] as const;
    expect(describeRestoreConflict({ date: DATE, changes: [...changes] })).toEqual([
      'última ingesta: ahora 21:30, en la copia 20:00',
      'dormir: ahora vacío, en la copia 23:30',
      'observaciones: se cambian por las de la copia',
      'peso: ahora 82 kg, en la copia 80,5 kg',
      'el día quedará pendiente de reenviar',
    ]);
  });
});

describe('cuándo recordar la copia', () => {
  const at = (day: string) => Date.parse(`${day}T12:00:00.000Z`);
  const log = (createdAt: string, updatedAt = createdAt) =>
    ({ createdAt: `${createdAt}T10:00:00.000Z`, updatedAt: `${updatedAt}T10:00:00.000Z` }) as DailyLog;
  const lastBackupAt = '2026-12-02T12:00:00.000Z';

  it('sin copias, a los 14 días del primer registro', () => {
    expect(getBackupReminder([], {}, at('2026-12-31'))).toBeNull();
    expect(getBackupReminder([log('2026-12-01')], {}, at('2026-12-14'))).toBeNull();
    expect(getBackupReminder([log('2026-12-01')], {}, at('2026-12-15'))).toEqual({
      daysSinceBackup: null,
    });
  });

  it('con copia, a los 14 días y solo si hay cambios posteriores', () => {
    const saved = log('2026-12-01');
    const edited = log('2026-12-01', '2026-12-03');
    expect(getBackupReminder([saved], { lastBackupAt }, at('2026-12-31'))).toBeNull();
    expect(getBackupReminder([edited], { lastBackupAt }, at('2026-12-15'))).toBeNull();
    expect(getBackupReminder([edited], { lastBackupAt }, at('2026-12-16'))).toEqual({
      daysSinceBackup: 14,
    });
  });

  it('respeta el aplazamiento', () => {
    const state = { snoozedUntil: '2026-12-20T12:00:00.000Z' };
    expect(getBackupReminder([log('2026-12-01')], state, at('2026-12-19'))).toBeNull();
    expect(getBackupReminder([log('2026-12-01')], state, at('2026-12-21'))).not.toBeNull();
  });
});

describe('en la app', () => {
  const store = useReganeStore();
  const setClock = (iso: string) => vi.setSystemTime(new Date(iso));

  async function settle() {
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => setTimeout(resolve, 2));
      await flushPromises();
    }
  }

  async function chooseFile(content: string) {
    const wrapper = mount(SettingsView);
    const input = wrapper.find<HTMLInputElement>('input[type=file]');
    const file = { text: async () => content } as File;
    Object.defineProperty(input.element, 'files', { value: [file] });
    await input.trigger('change');
    await settle();
    return wrapper;
  }

  async function restore(content: string) {
    const wrapper = await chooseFile(content);
    const text = wrapper.text();
    wrapper.unmount();
    return text;
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.mocked(downloadFile).mockClear();
    setClock('2026-12-01T12:00:00Z');
    await store.initStore();
    await store.resetAllData();
  });
  afterEach(() => vi.useRealTimers());

  it('recuerda, guarda la copia completa y deja de recordar', async () => {
    await store.upsertLog({ date: DATE, wakeUpTime: '07:30' });
    const wrapper = mount(BackupReminder);
    expect(wrapper.text()).toBe('');

    setClock('2026-12-20T12:00:00Z');
    await store.initStore();
    store.goToToday();
    await settle();
    expect(wrapper.text()).toContain('Todavía no has guardado ninguna copia');

    // Un cambio hecho en otra ventana también entra en la copia
    await saveDailyLog({ date: '2026-12-02', notes: 'otra ventana' });
    await wrapper.findAll('button')[1].trigger('click');
    await settle();
    expect(parseBackup(vi.mocked(downloadFile).mock.calls[0][0]).logs).toHaveLength(2);
    expect(await getBackupState()).toEqual({ lastBackupAt: '2026-12-20T12:00:00.000Z' });
    expect(wrapper.text()).toBe('');
    wrapper.unmount();
  });

  it('"Más tarde" lo oculta 3 días, también tras recargar', async () => {
    await store.upsertLog({ date: DATE, wakeUpTime: '07:30' });
    setClock('2026-12-20T12:00:00Z');
    store.goToToday();
    const wrapper = mount(BackupReminder);
    await wrapper.findAll('button')[0].trigger('click');
    await settle();
    // Recargar: la memoria se pierde y el estado vuelve de IndexedDB
    store.backupState.value = {};
    await store.initStore();
    expect(store.backupReminder.value).toBeNull();
    setClock('2026-12-24T12:00:00Z');
    store.goToToday();
    expect(store.backupReminder.value).not.toBeNull();
    wrapper.unmount();
  });

  it('restaura lo válido y enseña lo descartado', async () => {
    const text = await restore(
      JSON.stringify([FULL_DAY, { ...FULL_DAY, date: '2026-12-02', wakeUpTime: '29:99' }])
    );
    expect(text).toContain('Restaurados 2 registro(s)');
    expect(text).toContain('2026-12-02: despertar (29:99)');
    expect(await getDailyLog(DATE)).toEqual(FULL_DAY);
    expect((await getBackupState()).lastBackupAt).toBeDefined();
  });

  it('restaurar sobre datos existentes no cuenta como copia', async () => {
    await store.upsertLog({ date: '2026-11-30', notes: 'solo aquí' });
    await restore(JSON.stringify([FULL_DAY]));
    expect((await getBackupState()).lastBackupAt).toBeUndefined();
  });

  describe('con una copia antigua', () => {
    const content = JSON.stringify([
      { ...FULL_DAY, wakeUpTime: '29:99' },
      { ...FULL_DAY, date: '2026-12-02' },
    ]);

    async function chooseOldBackup() {
      setClock('2026-12-10T12:00:00Z');
      await store.upsertLog({ date: DATE, lastMealTime: '21:30' });
      const before = await getAllDailyLogs();
      const wrapper = await chooseFile(content);
      const click = async (label: string) => {
        await wrapper.findAll('button').find((b) => b.text() === label)!.trigger('click');
        await settle();
      };
      return { wrapper, before, click };
    }

    it('enseña los días y cancelar no cambia nada', async () => {
      const { wrapper, before, click } = await chooseOldBackup();
      const warning = wrapper.find('[role=alert]').text();
      expect(warning).toContain('Martes, 1 de dic de 2026');
      expect(warning).not.toContain('2 de dic de 2026');
      expect(warning).toContain('última ingesta: ahora 21:30, en la copia 20:00');
      expect(await getAllDailyLogs()).toEqual(before);

      await click('Cancelar');
      expect(wrapper.find('[role=alert]').exists()).toBe(false);
      expect(wrapper.text()).toContain('No se ha cambiado nada');
      expect(await getAllDailyLogs()).toEqual(before);
      expect(await getBackupState()).toEqual({});
      wrapper.unmount();
    });

    it('confirmar restaura y enseña los datos descartados', async () => {
      const { wrapper, click } = await chooseOldBackup();
      await click('Sí, restaurar');
      expect(wrapper.text()).toContain('Restaurados 2 registro(s)');
      expect(wrapper.text()).toContain(`${DATE}: despertar (29:99)`);
      expect(wrapper.text()).not.toContain('Sí, restaurar');
      expect((await getDailyLog(DATE))?.lastMealTime).toBe('20:00');
      wrapper.unmount();
    });
  });

  it.each(['[]', '{"a":1}', 'no es json'])('no cambia nada con el archivo %s', async (content) => {
    await store.upsertLog({ date: DATE, wakeUpTime: '06:00' });
    const before = await getAllDailyLogs();
    expect(await restore(content)).toContain('No se ha cambiado nada');
    expect(await getAllDailyLogs()).toEqual(before);
  });
});

describe('almacenamiento persistente', () => {
  it('se pide una sola vez y solo cuando hay datos', async () => {
    vi.resetModules();
    const persist = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('navigator', {
      ...navigator,
      onLine: true,
      storage: { persist, persisted: vi.fn().mockResolvedValue(false) },
    });
    const { useReganeStore: freshStore } = await import('@/composables/useReganeStore');
    const store = freshStore();
    await store.resetAllData();
    await store.initStore();
    expect(persist).not.toHaveBeenCalled();

    await store.upsertLog({ date: DATE, wakeUpTime: '07:30' });
    await store.upsertLog({ date: DATE, notes: 'x' });
    await flushPromises();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(store.isStoragePersisted.value).toBe(true);
    vi.unstubAllGlobals();
  });
});
