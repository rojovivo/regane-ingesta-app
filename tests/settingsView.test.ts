import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { getGoogleFormConfig } from '@/db';
import { useReganeStore } from '@/composables/useReganeStore';
import SettingsView from '@/views/SettingsView.vue';
import TodayView from '@/views/TodayView.vue';

const store = useReganeStore();
const GOOD = 'https://docs.google.com/forms/d/e/abc/viewform';
const SHEET = 'https://docs.google.com/spreadsheets/d/abc/edit';
const VALID = 'Enlace de Google Forms válido';
const REJECTED = 'Este enlace no sirve para responder el formulario';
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

  it('explica qué pasa si ya había guardado un enlace que no sirve', async () => {
    await saveConfig(SHEET);
    wrapper = mount(TodayView);
    await settle();
    expect(wrapper.text()).toContain('Configura el enlace del formulario REGANE en Ajustes');
    wrapper.unmount();

    wrapper = mount(SettingsView);
    expect(wrapper.text()).toContain(REJECTED);
  });
});
