import { describe, expect, it } from 'vitest';
import { DEFAULT_GOOGLE_FORM_CONFIG } from '@/db';
import {
  buildFormParams,
  buildPrefilledUrl,
  isValidGoogleFormUrl,
  normalizeGoogleFormViewUrl,
} from '@/services/googleForms';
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

describe('enlace del formulario', () => {
  const FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSd-abc_123';

  it.each([
    `${FORM}/viewform`,
    ` ${FORM}/viewform?usp=sf_link `,
    `${FORM}/viewform?usp=pp_url&entry.451678632=2026-12-01`,
    `${FORM}/viewform/`,
    `${FORM}/formResponse`,
    `${FORM}/closedform`,
    'http://docs.google.com/forms/d/e/1FAIpQLSd-abc_123/viewform',
    'https://docs.google.com/forms/d/1abcDEF-gh_i/viewform',
    'https://docs.google.com/forms/u/0/d/e/1FAIpQLSd-abc_123/viewform',
    'https://docs.google.com/a/universidad.es/forms/d/e/1FAIpQLSd-abc_123/viewform',
  ])('acepta %s', (url) => {
    expect(isValidGoogleFormUrl(url)).toBe(true);
    // Lo que se guarda en Ajustes tiene que seguir valiendo en Hoy
    expect(isValidGoogleFormUrl(normalizeGoogleFormViewUrl(url))).toBe(true);
  });

  it.each([
    '',
    'viewform',
    'https://forms.gle/AbCdEf123456',
    'https://docs.google.com/spreadsheets/d/1abcDEF/edit#gid=0',
    'https://docs.google.com/document/d/1abcDEF/edit',
    'https://docs.google.com/forms/',
    'https://docs.google.com/forms/d/1abcDEF/edit',
    'https://docs.google.com/forms/d/1abcDEF/edit#responses',
    'https://docs.google.com/forms/d/1abcDEF/prefill',
    `${FORM}/viewanalytics`,
    FORM,
    'https://docs.google.com/spreadsheets/d/1abcDEF/edit?x=/forms/d/e/abc/viewform',
    'https://docs.google.com.ejemplo.com/forms/d/e/abc/viewform',
    'https://ejemplo.com/forms/d/e/abc/viewform',
    'javascript://docs.google.com/forms/d/e/abc/viewform',
  ])('rechaza «%s»', (url) => {
    expect(isValidGoogleFormUrl(url)).toBe(false);
  });

  it.each([`${FORM}/viewform/`, `${FORM}/ViewForm`, `${FORM}/closedform`, `${FORM}/viewform?edit2=2_abc`])(
    'abre %s como un formulario nuevo y relleno',
    (viewFormUrl) => {
      const url = new URL(
        buildPrefilledUrl(DAY, { ...DEFAULT_GOOGLE_FORM_CONFIG, viewFormUrl })
      );
      expect(url.origin + url.pathname).toBe(`${FORM}/viewform`);
      expect(url.searchParams.get(entryIds.date!)).toBe('2026-12-01');
      expect(url.searchParams.has('edit2')).toBe(false);
    }
  );
});
