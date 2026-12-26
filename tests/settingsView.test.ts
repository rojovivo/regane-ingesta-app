import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { getGoogleFormConfig } from '@/db';
import { useReganeStore } from '@/composables/useReganeStore';
import SettingsView from '@/views/SettingsView.vue';
import TodayView from '@/views/TodayView.vue';

const store = useReganeStore();
const GOOD = 'https://docs.google.com/forms/d/e/abc/viewform';
const SHORT = 'https://forms.gle/AbCdEf123456';
const SHEET = 'https://docs.google.com/spreadsheets/d/abc/edit';
const VALID = 'Enlace de Google Forms válido';
const REJECTED = 'Este enlace no sirve para responder el formulario';
const SHORT_REJECTED = 'Con este enlace corto, el formulario se abriría vacío';
let wrapper: VueWrapper;

async function settle() {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2));
    await flushPromises();
  }
}

const saveConfig = (viewFormUrl: string) =>
  store.updateFormConfig({ viewFormUrl, formResponseUrl: '', entryIds: {} });
const typeUrl = (url: string) => wrapper.find('#regane-form-url').setValue(url);
async function save() {
  await wrapper.findAll('button').find((b) => b.text() === 'Guardar enlace')!.trigger('click');
  await settle();
}

beforeEach(async () => {
  await store.initStore();
  await store.resetAllData();
});
afterEach(() => wrapper?.unmount());

it('Ajustes aclara, sin desplegar nada, que la app no es oficial', () => {
  wrapper = mount(SettingsView);
  expect(wrapper.text()).toContain('App independiente, no oficial');
});

describe('enlace del formulario en Ajustes', () => {
  it('no guarda una hoja de cálculo, conserva el enlace anterior y dice cuál pegar', async () => {
    await saveConfig(GOOD);
    wrapper = mount(SettingsView);
    await typeUrl(SHEET);
    expect(wrapper.text()).not.toContain(VALID);
    expect(wrapper.text()).not.toContain(REJECTED);

    await save();
    expect(wrapper.find('[role="alert"]').text()).toContain('viewform');
    expect((await getGoogleFormConfig()).viewFormUrl).toBe(GOOD);

    await typeUrl(GOOD);
    expect(wrapper.text()).not.toContain(REJECTED);
    expect(wrapper.text()).toContain(VALID);
  });

  it('guarda un enlace correcto', async () => {
    wrapper = mount(SettingsView);
    await typeUrl(`${GOOD}?usp=sf_link`);
    await save();
    expect(wrapper.text()).toContain('guardado correctamente');
    expect((await getGoogleFormConfig()).viewFormUrl).toBe(GOOD);
  });

  it('no guarda un enlace corto y explica cómo conseguir el largo', async () => {
    wrapper = mount(SettingsView);
    await typeUrl(SHORT);
    expect(wrapper.text()).not.toContain(VALID);
    await save();
    expect(wrapper.find('[role="alert"]').text()).toContain(SHORT_REJECTED);
    expect((await getGoogleFormConfig()).viewFormUrl).toBe('');
  });

  it.each([
    ['una hoja de cálculo', SHEET, REJECTED],
    ['un enlace corto', SHORT, SHORT_REJECTED],
  ])('explica qué pasa si ya había guardado %s', async (_label, url, message) => {
    await saveConfig(url);
    wrapper = mount(TodayView);
    await settle();
    expect(wrapper.text()).toContain('Configura el enlace del formulario REGANE en Ajustes');
    wrapper.unmount();

    wrapper = mount(SettingsView);
    expect(wrapper.find('[role="alert"]').text()).toContain(message);
  });
});
