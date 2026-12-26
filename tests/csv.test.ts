import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { useReganeStore } from '@/composables/useReganeStore';
import { db, saveDailyLog } from '@/db';
import { buildCsv } from '@/services/csv';
import { downloadFile } from '@/services/downloadFile';
import type { DailyLog, SyncStatus } from '@/types/regane';
import SettingsView from '@/views/SettingsView.vue';
import StatsView from '@/views/StatsView.vue';

vi.mock('@/services/downloadFile', () => ({ downloadFile: vi.fn() }));

const HEADER =
  'Fecha;Despertar;Primera ingesta;Última ingesta;Dormir;Peso (kg);Hora del peso;Observaciones;Estado;Enviado el;Hora de envío';
const DAY: DailyLog = {
  date: '2026-12-01',
  wakeUpTime: '07:30',
  firstMealTime: '09:00',
  lastMealTime: '20:00',
  sleepTime: '00:15',
  weightKg: 80.55,
  weightTimestamp: '07:31:00',
  notes: 'viaje',
  syncStatus: 'sent',
  sentAt: new Date(2026, 11, 1, 22, 5).toISOString(),
  createdAt: '2026-12-01T07:30:00.000Z',
  updatedAt: '2026-12-01T22:05:00.000Z',
};
const EMPTY_DAY: DailyLog = { date: '2026-12-02', syncStatus: 'draft', createdAt: '', updatedAt: '' };
const row = (log: Partial<DailyLog>) => buildCsv([{ ...EMPTY_DAY, ...log }]).split('\r\n')[1];

describe('tabla para Excel en español', () => {
  it('lleva BOM, punto y coma, títulos en español y coma decimal', () => {
    expect(buildCsv([DAY])).toBe(
      `\uFEFF${HEADER}\r\n` +
        '2026-12-01;07:30;09:00;20:00;00:15;80,55;07:31:00;"viaje";Enviado;2026-12-01;22:05\r\n'
    );
  });

  it('deja vacío lo que no se anotó, sin mover las columnas', () => {
    expect(row({})).toBe('2026-12-02;;;;;;;"";Borrador;;');
  });

  it('una nota con separadores, comillas o saltos de línea no rompe la fila', () => {
    expect(buildCsv([{ ...EMPTY_DAY, notes: 'pan; "poco"\nagua' }])).toContain(
      ';"pan; ""poco""\nagua";Borrador;;\r\n'
    );
  });

  it.each(['=1+1', '+1 café', '-cena', '@casa', ' =1+1'])(
    'la nota «%s» no se ejecuta como fórmula',
    (notes) => {
      expect(row({ notes })).toContain(`;"'${notes}";`);
    }
  );

  it.each<[SyncStatus, string]>([
    ['ready', 'Pendiente de enviar'],
    ['modified', 'Pendiente de reenviar'],
    ['error', 'Error de envío'],
  ])('escribe el estado %s en español', (syncStatus, label) => {
    expect(row({ syncStatus })).toBe(`2026-12-02;;;;;;;"";${label};;`);
  });
});

describe('en la app', () => {
  beforeEach(async () => {
    vi.mocked(downloadFile).mockClear();
    await db.dailyLogs.clear();
  });

  it('Ajustes descarga la tabla con los registros', async () => {
    await saveDailyLog({ date: '2026-12-01', wakeUpTime: '07:30', weightKg: 80.5 });
    await useReganeStore().refreshLogs();
    const wrapper = mount(SettingsView);
    await wrapper.findAll('button').find((b) => b.text() === 'Exportar Excel/CSV')!.trigger('click');

    const [content, type, filename] = vi.mocked(downloadFile).mock.calls[0];
    expect(content).toContain(`${HEADER}\r\n2026-12-01;07:30;;;;80,5;`);
    expect(type).toContain('text/csv');
    expect(filename).toMatch(/^regane-registros-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(wrapper.text()).toContain('Tabla CSV descargada con 1 día(s).');
  });

  it('con la app vacía ofrece restaurar una copia, no datos de prueba', async () => {
    await useReganeStore().refreshLogs();
    await flushPromises();
    expect(mount(SettingsView).text()).not.toContain('Datos de prueba');

    const stats = mount(StatsView);
    expect(stats.text()).not.toContain('Demo');
    await stats.findAll('button').find((b) => b.text() === 'Restaurar copia')!.trigger('click');
    expect(useReganeStore().activeTab.value).toBe('settings');
  });
});
