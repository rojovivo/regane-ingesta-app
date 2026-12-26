import { describe, expect, it } from 'vitest';
import { DEFAULT_GOOGLE_FORM_CONFIG } from '@/db';
import { buildFormParams } from '@/services/googleForms';
import type { DailyLog } from '@/types/regane';

const DAY: DailyLog = {
  date: '2026-12-01',
  wakeUpTime: '07:30',
  firstMealTime: '09:00',
  lastMealTime: '20:00',
  sleepTime: '23:30',
  syncStatus: 'ready',
  createdAt: '',
  updatedAt: '',
};
const { entryIds } = DEFAULT_GOOGLE_FORM_CONFIG;
const send = (log: Partial<DailyLog>) =>
  buildFormParams({ ...DAY, ...log }, DEFAULT_GOOGLE_FORM_CONFIG);
const sentNotes = (log: Partial<DailyLog>) => send(log).get(entryIds.notes!);

describe('observaciones que recibe el estudio', () => {
  it('aclara una última ingesta de madrugada y mantiene la fecha del día que termina', () => {
    const params = send({ lastMealTime: '00:30', sleepTime: '01:00' });
    expect(params.get(entryIds.notes!)).toBe('Última ingesta a las 00:30 del día siguiente');
    expect(params.get(entryIds.lastMealTime!)).toBe('00:30');
    expect(params.get(entryIds.date!)).toBe('2026-12-01');
  });

  it('conserva la nota del participante', () => {
    expect(sentNotes({ lastMealTime: '05:59', notes: ' cena familiar ' })).toBe(
      'Última ingesta a las 05:59 del día siguiente. cena familiar'
    );
  });

  it('no repite la aclaración si el participante ya la escribió', () => {
    const notes = 'Viaje, última ingesta a las 00:30 del día siguiente';
    expect(sentNotes({ lastMealTime: '00:30', notes })).toBe(notes);
  });

  it('dormir de madrugada no necesita aclaración', () => {
    expect(sentNotes({ sleepTime: '00:30' })).toBeNull();
    expect(sentNotes({ sleepTime: '00:30', notes: 'viaje' })).toBe('viaje');
  });

  it('no añade nada si las dos ingestas son de la misma madrugada', () => {
    expect(sentNotes({ firstMealTime: '04:00', lastMealTime: '05:00' })).toBeNull();
  });
});
