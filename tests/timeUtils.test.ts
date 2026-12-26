import { describe, expect, it } from 'vitest';
import {
  calculateEatingWindow,
  detectLastMealTypo,
  resolveStampDate,
  shouldReturnToToday,
} from '@/services/timeUtils';
import type { DailyLog } from '@/types/regane';

describe('ventana de ingesta', () => {
  it.each([
    ['09:00', '20:00', 660, false],
    ['14:00', '00:30', 630, true],
    ['14:00', '05:59', 959, true],
    ['01:00', '04:00', 180, false],
    ['09:00', '09:00', 0, false],
  ])('%s → %s dura %i min', (first, last, minutes, crossesMidnight) => {
    expect(calculateEatingWindow(first, last)).toMatchObject({
      minutes,
      crossesMidnight,
      isInvalid: false,
    });
  });

  it('a partir de las 06:00, una última ingesta anterior a la primera es incoherente', () => {
    expect(calculateEatingWindow('14:00', '06:00')?.isInvalid).toBe(true);
  });
});

describe('aviso de errata en la última ingesta', () => {
  it('sugiere la tarde para una hora de mañana', () => {
    expect(detectLastMealTypo('09:45', '09:00')?.suggestedTime).toBe('21:45');
  });
  it('no avisa con una ingesta de madrugada plausible', () => {
    expect(detectLastMealTypo('00:30', '14:00')).toBeNull();
  });
  it('avisa si la madrugada implicaría una ventana desmesurada', () => {
    expect(detectLastMealTypo('05:30', '09:00')?.suggestedTime).toBe('17:30');
  });
});

describe('día al que pertenece "Ahora"', () => {
  const TODAY = '2027-01-01';
  const YESTERDAY = '2026-12-31';
  const logs = (...entries: Array<Partial<DailyLog> & { date: string }>) =>
    new Map(entries.map((l) => [l.date, l as DailyLog]));
  const activeYesterday = logs({ date: YESTERDAY, wakeUpTime: '07:30' });

  it.each(['lastMealTime', 'sleepTime'] as const)('%s de madrugada cierra ayer', (field) => {
    expect(resolveStampDate(field, '00:30', TODAY, activeYesterday)).toBe(YESTERDAY);
    expect(resolveStampDate(field, '05:59', TODAY, activeYesterday)).toBe(YESTERDAY);
    expect(resolveStampDate(field, '06:00', TODAY, activeYesterday)).toBe(TODAY);
    expect(resolveStampDate(field, '23:59', TODAY, activeYesterday)).toBe(TODAY);
  });

  it.each(['wakeUpTime', 'firstMealTime'] as const)('%s siempre es de hoy', (field) => {
    expect(resolveStampDate(field, '05:00', TODAY, activeYesterday)).toBe(TODAY);
  });

  it('es de hoy si ayer no tiene actividad o si hoy ya ha empezado', () => {
    expect(resolveStampDate('sleepTime', '00:30', TODAY, logs())).toBe(TODAY);
    const started = logs(
      { date: YESTERDAY, wakeUpTime: '07:30' },
      { date: TODAY, wakeUpTime: '04:00' }
    );
    expect(resolveStampDate('sleepTime', '05:30', TODAY, started)).toBe(TODAY);
  });
});

describe('volver a la app', () => {
  const MIN = 60_000;
  const base = {
    hiddenMs: 2 * MIN,
    dayChanged: false,
    followsToday: true,
    awaitingConfirmation: false,
  };

  it.each([
    ['vuelta rápida el mismo día', {}, false],
    ['cambió el día', { dayChanged: true }, true],
    ['cambió el día con un envío por confirmar', { dayChanged: true, awaitingConfirmation: true }, false],
    ['al día siguiente con un envío por confirmar', { dayChanged: true, awaitingConfirmation: true, hiddenMs: 480 * MIN }, true],
    ['al día siguiente desde un día elegido a mano', { dayChanged: true, followsToday: false, hiddenMs: 480 * MIN }, true],
    ['mismo día desde un día elegido a mano', { followsToday: false, hiddenMs: 480 * MIN }, false],
  ])('%s', (_label, change, expected) => {
    expect(shouldReturnToToday({ ...base, ...change })).toBe(expected);
  });
});
