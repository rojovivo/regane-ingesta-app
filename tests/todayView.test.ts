import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { db, deleteDailyLog, getDailyLog, saveDailyLog } from '@/db';
import { useReganeStore } from '@/composables/useReganeStore';
import HistoryView from '@/views/HistoryView.vue';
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
let dayCheckTick: () => void;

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

async function tickDayCheck() {
  dayCheckTick();
  await settle();
}

const notesField = () => wrapper.find<HTMLTextAreaElement>('#daily-notes-input');
const weightField = () => wrapper.find<HTMLInputElement>('#weight-kg-input');
const openedParams = (call: number) =>
  new URL(vi.mocked(window.open).mock.calls[call][0] as string).searchParams;

const button = (text: string) => wrapper.findAll('button').find((b) => b.text().includes(text));
async function click(text: string) {
  await button(text)!.trigger('click');
  await settle();
}
async function pressNow(card: 0 | 1 | 2 | 3) {
  await wrapper.findAll('button').filter((b) => b.text() === 'Ahora')[card].trigger('click');
  await settle();
}

beforeAll(async () => {
  // El temporizador de cambio de día se captura para dispararlo a mano
  const setIntervalSpy = vi.spyOn(window, 'setInterval');
  await store.initStore();
  dayCheckTick = setIntervalSpy.mock.calls.find(([, ms]) => ms === 30_000)![0] as () => void;
  setIntervalSpy.mockRestore();
});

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

describe('tarjetas de horas', () => {
  it('la «×» solo sale con la hora puesta y borra esa hora, no las demás', async () => {
    await saveDailyLog({ date: '2026-12-10', ...FULL_DAY, sleepTime: undefined });
    await openApp();
    expect(wrapper.find('[aria-label="Borrar hora de Dormir"]').exists()).toBe(false);

    await wrapper.find('[aria-label="Borrar hora de Primera ingesta"]').trigger('click');
    await settle();
    const log = await getDailyLog('2026-12-10');
    expect(log?.firstMealTime).toBeUndefined();
    expect(log).toMatchObject({ wakeUpTime: '07:30', lastMealTime: '20:00' });
  });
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

  it('aclara al estudio una última ingesta de madrugada sin cambiar la nota guardada', async () => {
    await saveDailyLog({ date: '2026-12-10', ...FULL_DAY, lastMealTime: '00:30', notes: 'viaje' });
    await openApp();
    expect(wrapper.text()).toContain('«Última ingesta a las 00:30 del día siguiente»');
    await click('Enviar a Google Forms');
    expect(openedParams(0).get('entry.1138439840')).toBe(
      'Última ingesta a las 00:30 del día siguiente. viaje'
    );
    expect(notesField().element.value).toBe('viaje');
    expect((await getDailyLog('2026-12-10'))?.notes).toBe('viaje');

    await store.upsertLog({ date: '2026-12-10', lastMealTime: '22:00' });
    await settle();
    expect(wrapper.text()).not.toContain('del día siguiente');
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

describe('confirmar el envío', () => {
  beforeEach(async () => {
    await saveDailyLog({ date: '2026-12-10', ...FULL_DAY });
    await openApp();
    await click('Enviar a Google Forms');
  });

  it('no permite abrir una segunda versión sin resolver la primera', async () => {
    await store.upsertLog({ date: '2026-12-10', lastMealTime: '21:00' });
    await settle();
    expect(button('a Google Forms')).toBeUndefined();

    await click('No lo he enviado');
    await click('Enviar a Google Forms');
    expect(openedParams(0).get('entry.1301715307')).toBe('20:00');
    expect(openedParams(1).get('entry.1301715307')).toBe('21:00');
    await click('Ya lo he enviado');
    expect((await getDailyLog('2026-12-10'))?.syncStatus).toBe('sent');
  });

  it('una nota escrita después de abrir el formulario deja el día por reenviar', async () => {
    // Sin blur, como puede ocurrir al tocar un botón en iOS
    await notesField().setValue('nota tardía');
    await click('Ya lo he enviado');
    expect(await getDailyLog('2026-12-10')).toMatchObject({
      notes: 'nota tardía',
      syncStatus: 'modified',
    });
    expect(wrapper.text()).toContain('Has cambiado datos después de abrir el formulario');
  });

  it('borrar el día descarta la confirmación', async () => {
    await store.removeLog('2026-12-10');
    await settle();
    expect(button('Ya lo he enviado')).toBeUndefined();
  });

  it('no anuncia éxito si otra ventana borró el día', async () => {
    await deleteDailyLog('2026-12-10');
    await click('Ya lo he enviado');
    expect(wrapper.text()).not.toContain('Día marcado como enviado');
    expect(wrapper.text()).toContain('Este día ya no está guardado');
    expect(await getDailyLog('2026-12-10')).toBeUndefined();
  });
});

describe('borradores', () => {
  it('cambiar de día mientras se guarda no abre el formulario de otro día', async () => {
    await saveDailyLog({ date: '2026-12-10', ...FULL_DAY });
    await openApp();
    await weightField().setValue('90');
    void button('Enviar a Google Forms')!.trigger('click');
    void wrapper.find('[aria-label="Día anterior"]').trigger('click');
    await settle();
    expect(window.open).not.toHaveBeenCalled();
    expect((await getDailyLog('2026-12-10'))?.weightKg).toBe(90);
    expect(await getDailyLog('2026-12-09')).toBeUndefined();
  });

  it('se guardan sin blur al cambiar de pestaña y al salir de la app', async () => {
    await openApp();
    await notesField().setValue('primera');
    await setVisibility('hidden');
    expect((await getDailyLog('2026-12-10'))?.notes).toBe('primera');
    await notesField().setValue('segunda');
    wrapper.unmount();
    await settle();
    expect((await getDailyLog('2026-12-10'))?.notes).toBe('segunda');
  });

  it.each([
    ['80,5', 80.5],
    ['8', undefined],
  ])('un peso "%s" a medias al cambiar el día queda en su día', async (draft, expected) => {
    await openApp();
    await weightField().setValue(draft);
    store.openDateInToday('2026-12-09');
    await settle();
    expect((await getDailyLog('2026-12-10'))?.weightKg).toBe(expected);
    expect(await getDailyLog('2026-12-09')).toBeUndefined();
    expect(weightField().element.value).toBe('');
  });

  it('borrar el texto del peso borra el peso', async () => {
    await saveDailyLog({ date: '2026-12-10', weightKg: 80, weightTimestamp: '07:00:00' });
    await openApp();
    await weightField().setValue('');
    await weightField().trigger('blur');
    await settle();
    const log = await getDailyLog('2026-12-10');
    expect(log?.weightKg).toBeUndefined();
    expect(log?.weightTimestamp).toBeUndefined();
  });
});

describe('otra ventana cambia los datos', () => {
  it('"Ahora" no pisa una hora que esta ventana no mostraba', async () => {
    await openApp();
    await saveDailyLog({ date: '2026-12-10', wakeUpTime: '06:20' });
    await pressNow(0);
    expect((await getDailyLog('2026-12-10'))?.wakeUpTime).toBe('06:20');
    expect(store.shortcutNotice.value).toContain('ya estaba anotado a las 06:20');
    await pressNow(0);
    expect((await getDailyLog('2026-12-10'))?.wakeUpTime).toBe('12:00');
  });

  it('"Ahora" decide el día con el despertar ya guardado', async () => {
    await saveDailyLog({ date: '2026-12-10', wakeUpTime: '07:30' });
    setClock('2026-12-11T05:30:00');
    await openApp();
    await saveDailyLog({ date: '2026-12-11', wakeUpTime: '05:00' });
    await pressNow(2);
    expect((await getDailyLog('2026-12-10'))?.lastMealTime).toBeUndefined();
    expect((await getDailyLog('2026-12-11'))?.lastMealTime).toBe('05:30');
  });

  it('una nota con foco pero sin editar no revierte la más reciente', async () => {
    await saveDailyLog({ date: '2026-12-10', notes: 'original' });
    await openApp();
    notesField().element.focus();
    await saveDailyLog({ date: '2026-12-10', notes: 'nueva' });
    await setVisibility('hidden');
    setClock('2026-12-11T07:00:00');
    await setVisibility('visible');
    expect((await getDailyLog('2026-12-10'))?.notes).toBe('nueva');
  });

  it('al volver a la app se ven los cambios', async () => {
    await openApp();
    await setVisibility('hidden');
    await saveDailyLog({ date: '2026-12-10', notes: 'desde otra ventana' });
    await setVisibility('visible');
    expect(notesField().element.value).toBe('desde otra ventana');
  });
});

describe('accesos directos', () => {
  async function launch(stamp: string) {
    window.history.replaceState({}, '', `/?stamp=${stamp}`);
    await store.initStore();
    await settle();
  }

  it('dormir de madrugada cierra ayer y limpia la URL', async () => {
    await saveDailyLog({ date: '2026-12-10', wakeUpTime: '07:30' });
    setClock('2026-12-11T00:30:00');
    await launch('sleepTime');
    expect((await getDailyLog('2026-12-10'))?.sleepTime).toBe('00:30');
    expect(window.location.search).toBe('');
  });

  it('si ayer ya tenía hora de dormir avisa, sin pisarla ni anotarla en el día nuevo', async () => {
    await saveDailyLog({ date: '2026-12-10', ...FULL_DAY });
    setClock('2026-12-11T04:30:00');
    await launch('sleepTime');
    expect((await getDailyLog('2026-12-10'))?.sleepTime).toBe('23:30');
    expect(await getDailyLog('2026-12-11')).toBeUndefined();
    expect(store.shortcutNotice.value).toContain('ya estaba anotado a las 23:30');
  });

  it('nunca sustituye una hora, aunque sea la visible', async () => {
    await saveDailyLog({ date: '2026-12-10', wakeUpTime: '07:30' });
    await launch('wakeUpTime');
    expect((await getDailyLog('2026-12-10'))?.wakeUpTime).toBe('07:30');
  });
});

describe('calendario para elegir el día', () => {
  const toggle = () => wrapper.find('[aria-controls="day-picker"]');
  const picker = () => wrapper.find('#day-picker');
  const day = (date: string) => picker().find(`[aria-label^="${date}"]`);
  const press = async (label: string) => {
    await wrapper.find(`[aria-label="${label}"]`).trigger('click');
    await settle();
  };
  async function openCalendar() {
    await toggle().trigger('click');
    await settle();
  }

  it('enseña el estado de cada día y resalta el que se está viendo', async () => {
    await saveDailyLog({ date: '2026-12-08', ...FULL_DAY }, 'sent');
    await saveDailyLog({ date: '2026-12-09', wakeUpTime: '07:30' });
    await openApp();
    expect(picker().exists()).toBe(false);
    await press('Día anterior');
    await openCalendar();
    expect(toggle().attributes('aria-expanded')).toBe('true');
    expect(day('2026-12-07').attributes('aria-label')).toBe('2026-12-07 · Sin datos');
    expect(day('2026-12-08').attributes('aria-label')).toBe('2026-12-08 · Enviado');
    expect(day('2026-12-09').attributes('aria-label')).toBe(
      '2026-12-09 · Pendiente de enviar · Día que estás viendo'
    );
  });

  it('elegir un día guarda lo escrito en el suyo, cambia de día y cierra', async () => {
    await openApp();
    await notesField().setValue('nota del 10');
    await openCalendar();
    await day('2026-12-05').trigger('click');
    await settle();
    expect(store.selectedDate.value).toBe('2026-12-05');
    expect(picker().exists()).toBe(false);
    expect(document.activeElement).toBe(toggle().element);
    expect((await getDailyLog('2026-12-10'))?.notes).toBe('nota del 10');
    expect(await getDailyLog('2026-12-05')).toBeUndefined();
  });

  it('se cierra al elegir el mismo día, con Escape o si el día cambia por otra vía', async () => {
    await openApp();
    await openCalendar();
    await day('2026-12-10').trigger('click');
    expect(picker().exists()).toBe(false);
    await openCalendar();
    await day('2026-12-10').trigger('keydown', { key: 'Escape' });
    expect(picker().exists()).toBe(false);
    await openCalendar();
    await press('Día anterior');
    expect(picker().exists()).toBe(false);
  });

  it('cambia de mes sin pasar del actual y se abre en el mes del día visible', async () => {
    await openApp();
    await openCalendar();
    expect(wrapper.find('[aria-label="Mes siguiente"]').attributes('disabled')).toBeDefined();
    await press('Mes anterior');
    expect(picker().text()).toContain('Noviembre de 2026');
    expect(store.selectedDate.value).toBe('2026-12-10');
    await day('2026-11-20').trigger('click');
    await settle();
    await openCalendar();
    expect(picker().text()).toContain('Noviembre de 2026');
    await press('Mes siguiente');
    expect(picker().text()).toContain('Diciembre de 2026');
  });

  it('no deja ir a días futuros', async () => {
    await openApp();
    const next = () => wrapper.find('[aria-label="Día siguiente"]').attributes('disabled');
    expect(next()).toBeDefined();
    await openCalendar();
    expect(day('2026-12-11').attributes('disabled')).toBeDefined();
    await press('Día anterior');
    expect(next()).toBeUndefined();
    await press('Día siguiente');
    expect(store.selectedDate.value).toBe('2026-12-10');
    expect(next()).toBeDefined();
  });
});

describe('cambio de día con la app abierta', () => {
  it('salta a hoy cuando el usuario deja de escribir', async () => {
    await openApp();
    notesField().element.focus();
    setClock('2026-12-11T00:01:00');
    await tickDayCheck();
    expect(store.selectedDate.value).toBe('2026-12-10');
    notesField().element.blur();
    await tickDayCheck();
    expect(store.selectedDate.value).toBe('2026-12-11');
  });

  it('no mueve un día elegido a mano', async () => {
    await openApp();
    store.openDateInToday('2026-12-05');
    setClock('2026-12-11T00:01:00');
    await tickDayCheck();
    expect(store.selectedDate.value).toBe('2026-12-05');
  });

  it('el calendario habilita el nuevo día', async () => {
    await openApp();
    const history = mount(HistoryView);
    const day11 = () => history.find('[aria-label^="2026-12-11"]').attributes('disabled');
    expect(day11()).toBeDefined();
    setClock('2026-12-11T00:01:00');
    await tickDayCheck();
    expect(day11()).toBeUndefined();
    history.unmount();
  });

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
    expect(store.shortcutNotice.value).toBeNull();
    expect((await getDailyLog('2026-12-10'))?.lastMealTime).toBe('00:20');
  });

  it('respeta un día elegido a mano', async () => {
    await openApp();
    store.openDateInToday('2026-12-05');
    await settle();
    await pressNow(1);
    expect((await getDailyLog('2026-12-05'))?.firstMealTime).toBe('12:00');
  });

  it('volver de Google Forms pasada la medianoche conserva la confirmación y después salta a hoy', async () => {
    await saveDailyLog({ date: '2026-12-10', ...FULL_DAY });
    setClock('2026-12-10T23:59:00');
    await openApp();
    await click('Enviar a Google Forms');
    await setVisibility('hidden');
    setClock('2026-12-11T00:01:00');
    await setVisibility('visible');
    await click('Ya lo he enviado');
    expect((await getDailyLog('2026-12-10'))?.syncStatus).toBe('sent');

    await tickDayCheck();
    expect(store.selectedDate.value).toBe('2026-12-11');
  });
});
