import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { db, getDailyLog, saveDailyLog } from '@/db';
import { useReganeStore } from '@/composables/useReganeStore';
import TodayView from '@/views/TodayView.vue';

const store = useReganeStore();
const FULL_DAY = {
  wakeUpTime: '07:30',
  firstMealTime: '09:00',
  lastMealTime: '20:00',
  sleepTime: '23:30',
};
let wrapper: VueWrapper;
let visibility: DocumentVisibilityState = 'visible';

// Solo se simula Date: fake-indexeddb necesita los temporizadores reales
const setClock = (local: string) => vi.setSystemTime(new Date(local));

async function settle() {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2));
    await flushPromises();
  }
}

async function openApp() {
  await store.initStore();
  store.goToToday();
  wrapper = mount(TodayView, { attachTo: document.body });
  await settle();
}

async function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
}

const button = (text: string) => wrapper.findAll('button').find((b) => b.text().includes(text));
async function click(text: string) {
  await button(text)!.trigger('click');
  await settle();
}
async function pressNow(card: 0 | 1 | 2 | 3) {
  await wrapper.findAll('button').filter((b) => b.text() === 'Ahora')[card].trigger('click');
  await settle();
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  vi.spyOn(window, 'open').mockReturnValue(null);
  visibility = 'visible';
  setClock('2026-12-10T12:00:00');
  await store.resetAllData();
  store.clearShortcutNotice();
  await store.updateFormConfig({
    viewFormUrl: 'https://docs.google.com/forms/d/e/abc/viewform',
    formResponseUrl: '',
    entryIds: {},
  });
});

afterEach(() => {
  wrapper?.unmount();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('envío', () => {
  it.each([
    ['de mañana', '11:30', '09:00'],
    ['de madrugada', '00:30', '14:00'],
  ])('permite enviar una última ingesta %s tal cual', async (_label, lastMealTime, firstMealTime) => {
    await saveDailyLog({ date: '2026-12-10', ...FULL_DAY, firstMealTime, lastMealTime });
    await openApp();
    await click('Enviar a Google Forms');
    const url = new URL(vi.mocked(window.open).mock.calls[0][0] as string);
    expect(url.searchParams.get('entry.1301715307')).toBe(lastMealTime);
    expect(url.searchParams.get('entry.451678632')).toBe('2026-12-10');
  });

  it('sigue bloqueando horas incoherentes', async () => {
    await saveDailyLog({ date: '2026-12-10', ...FULL_DAY, firstMealTime: '14:00', lastMealTime: '09:45' });
    await openApp();
    expect(button('Enviar a Google Forms')!.attributes('disabled')).toBeDefined();
  });

  it('enviar, editar y reenviar', async () => {
    await saveDailyLog({ date: '2026-12-10', ...FULL_DAY });
    await openApp();
    await click('Enviar a Google Forms');
    await click('Ya lo he enviado');
    expect((await getDailyLog('2026-12-10'))?.syncStatus).toBe('sent');

    await store.upsertLog({ date: '2026-12-10', lastMealTime: '22:00' });
    await settle();
    expect(store.pendingSyncCount.value).toBe(1);
    expect(wrapper.text()).not.toContain('Día marcado como enviado');
    await click('Reenviar cambios');
    expect(window.open).toHaveBeenCalledTimes(1);
    await click('Abrir de nuevo');
    expect(window.open).toHaveBeenCalledTimes(2);
    await click('Ya lo he enviado');
    expect((await getDailyLog('2026-12-10'))?.syncStatus).toBe('sent');
  });
});

describe('cambio de día con la app abierta', () => {
  it('por la mañana "Ahora" anota en hoy y no pisa el despertar de ayer', async () => {
    await saveDailyLog({ date: '2026-12-10', wakeUpTime: '07:30' });
    await openApp();
    setClock('2026-12-11T06:45:00');
    await pressNow(0);
    expect((await getDailyLog('2026-12-10'))?.wakeUpTime).toBe('07:30');
    expect((await getDailyLog('2026-12-11'))?.wakeUpTime).toBe('06:45');
    expect(store.selectedDate.value).toBe('2026-12-11');
  });

  it('al volver al día siguiente muestra hoy y guarda la nota a medias en su día', async () => {
    await saveDailyLog({ date: '2026-12-11', notes: 'nota de hoy' });
    await openApp();
    const notes = wrapper.find<HTMLTextAreaElement>('#daily-notes-input');
    notes.element.focus();
    await notes.setValue('nota de ayer');
    await setVisibility('hidden');
    setClock('2026-12-11T07:00:00');
    await setVisibility('visible');
    expect(store.selectedDate.value).toBe('2026-12-11');
    expect(notes.element.value).toBe('nota de hoy');
    expect((await getDailyLog('2026-12-10'))?.notes).toBe('nota de ayer');
    expect((await getDailyLog('2026-12-11'))?.notes).toBe('nota de hoy');
  });

  it('cambiar de día sin escribir no copia datos entre días', async () => {
    await saveDailyLog({ date: '2026-12-10', notes: 'diez', weightKg: 80 });
    await saveDailyLog({ date: '2026-12-09', notes: 'nueve', weightKg: 90 });
    await openApp();
    const before = await db.dailyLogs.toArray();
    await wrapper.find('[aria-label="Día anterior"]').trigger('click');
    await settle();
    await wrapper.find('[aria-label="Día siguiente"]').trigger('click');
    await settle();
    expect(await db.dailyLogs.toArray()).toEqual(before);
  });

  it('dormir pasada la medianoche cierra el día anterior', async () => {
    await saveDailyLog({ date: '2026-12-10', wakeUpTime: '07:30' });
    setClock('2026-12-11T00:20:00');
    await openApp();
    await pressNow(3);
    expect((await getDailyLog('2026-12-10'))?.sleepTime).toBe('00:20');
    expect(await getDailyLog('2026-12-11')).toBeUndefined();
  });

  it('no pisa una hora de ayer que no estaba a la vista', async () => {
    await saveDailyLog({ date: '2026-12-10', ...FULL_DAY });
    setClock('2026-12-11T00:20:00');
    await openApp();
    await pressNow(2);
    expect((await getDailyLog('2026-12-10'))?.lastMealTime).toBe('20:00');
    expect(store.shortcutNotice.value).toContain('ya estaba anotado a las 20:00');
    await pressNow(2);
    expect((await getDailyLog('2026-12-10'))?.lastMealTime).toBe('00:20');
  });

  it('respeta un día elegido a mano', async () => {
    await openApp();
    store.openDateInToday('2026-12-05');
    await settle();
    await pressNow(1);
    expect((await getDailyLog('2026-12-05'))?.firstMealTime).toBe('12:00');
  });

  it('volver de Google Forms pasada la medianoche conserva la confirmación', async () => {
    await saveDailyLog({ date: '2026-12-10', ...FULL_DAY });
    setClock('2026-12-10T23:59:00');
    await openApp();
    await click('Enviar a Google Forms');
    await setVisibility('hidden');
    setClock('2026-12-11T00:01:00');
    await setVisibility('visible');
    await click('Ya lo he enviado');
    expect((await getDailyLog('2026-12-10'))?.syncStatus).toBe('sent');
  });
});
