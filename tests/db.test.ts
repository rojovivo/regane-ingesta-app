import { beforeEach, describe, expect, it } from 'vitest';
import {
  db,
  getDailyLog,
  importDailyLogs,
  insertDemoLogs,
  markDailyLogSent,
  saveDailyLog,
} from '@/db';
import type { DailyLog } from '@/types/regane';

const DATE = '2026-12-01';
const FULL_DAY = {
  date: DATE,
  wakeUpTime: '07:30',
  firstMealTime: '09:00',
  lastMealTime: '20:00',
  sleepTime: '23:30',
};

async function saveSentDay(): Promise<DailyLog> {
  const saved = await saveDailyLog({ ...FULL_DAY, notes: 'viaje' });
  return (await markDailyLogSent(saved, '2026-12-01T22:00:00.000Z'))!;
}

beforeEach(async () => {
  await db.dailyLogs.clear();
});

describe('guardar un día', () => {
  it('pasa de borrador a listo al completar los 4 horarios, y vuelve si se borra uno', async () => {
    expect((await saveDailyLog({ date: DATE, wakeUpTime: '07:30' })).syncStatus).toBe('draft');
    expect((await saveDailyLog(FULL_DAY)).syncStatus).toBe('ready');

    const cleared = await saveDailyLog({ date: DATE, sleepTime: undefined });
    expect(cleared.sleepTime).toBeUndefined();
    expect(cleared.wakeUpTime).toBe('07:30');
    expect(cleared.syncStatus).toBe('draft');
  });

  it('no pierde datos si dos guardados coinciden', async () => {
    await Promise.all([
      saveDailyLog({ date: DATE, notes: 'nota' }),
      saveDailyLog({ date: DATE, firstMealTime: '09:00' }),
      saveDailyLog({ date: DATE, weightKg: 90 }),
    ]);
    expect(await getDailyLog(DATE)).toMatchObject({
      notes: 'nota',
      firstMealTime: '09:00',
      weightKg: 90,
    });
  });
});

describe('editar un día ya enviado', () => {
  it.each([
    ['una hora', { lastMealTime: '22:15' }],
    ['las observaciones', { notes: 'otra nota' }],
    ['borrar una hora', { sleepTime: undefined }],
  ])('queda pendiente de reenviar al cambiar %s', async (_label, change) => {
    const sent = await saveSentDay();
    const edited = await saveDailyLog({ date: DATE, ...change });
    expect(edited.syncStatus).toBe('modified');
    expect(edited.sentAt).toBe(sent.sentAt);
  });

  it('sigue enviado si no cambia nada o solo cambia el peso, que no se envía', async () => {
    await saveSentDay();
    expect((await saveDailyLog({ date: DATE })).syncStatus).toBe('sent');
    expect((await saveDailyLog({ date: DATE, weightKg: 90 })).syncStatus).toBe('sent');
  });

  it('sigue modificado en ediciones posteriores y vuelve a enviado al reenviarlo', async () => {
    await saveSentDay();
    await saveDailyLog({ date: DATE, lastMealTime: '22:15' });
    const edited = await saveDailyLog({ date: DATE, weightKg: 90 });
    expect(edited.syncStatus).toBe('modified');
    expect((await markDailyLogSent(edited))?.syncStatus).toBe('sent');
  });

  it('no da por enviado lo que cambió después de abrir el formulario', async () => {
    const opened = await saveDailyLog(FULL_DAY);
    await saveDailyLog({ date: DATE, lastMealTime: '21:00' });
    expect((await markDailyLogSent(opened))?.syncStatus).toBe('modified');
  });
});

describe('importar', () => {
  const partialLog: DailyLog = {
    date: DATE,
    wakeUpTime: '08:00',
    syncStatus: 'draft',
    createdAt: 'x',
    updatedAt: 'x',
  };

  it('un registro parcial completa el día sin borrar nada', async () => {
    await saveDailyLog({ ...FULL_DAY, weightKg: 90, notes: 'nota real' });
    await importDailyLogs([partialLog]);
    expect(await getDailyLog(DATE)).toMatchObject({
      ...FULL_DAY,
      wakeUpTime: '08:00',
      weightKg: 90,
      notes: 'nota real',
      syncStatus: 'ready',
    });
  });

  it('cambiar por importación un día enviado lo deja pendiente de reenviar', async () => {
    await saveSentDay();
    await importDailyLogs([partialLog]);
    expect(await getDailyLog(DATE)).toMatchObject({ wakeUpTime: '08:00', syncStatus: 'modified' });
  });

  it('un día enviado sigue enviado si lo importado no aporta cambios', async () => {
    const sent = await saveSentDay();
    await importDailyLogs([{ ...sent, syncStatus: 'ready', sentAt: undefined }]);
    expect(await getDailyLog(DATE)).toMatchObject({ syncStatus: 'sent', sentAt: sent.sentAt });
  });

  it('un registro marcado como enviado no da por enviados datos locales que no contenía', async () => {
    await saveDailyLog({ date: DATE, notes: 'solo en la app' });
    await importDailyLogs([{ ...(FULL_DAY as DailyLog), syncStatus: 'sent' }]);
    expect((await getDailyLog(DATE))?.syncStatus).toBe('modified');
  });

  it('un peso importado no hereda la hora de otra medición', async () => {
    const imported = { date: DATE, syncStatus: 'draft', createdAt: 'x', updatedAt: 'x' } as DailyLog;
    await saveDailyLog({ date: DATE, weightKg: 82, weightTimestamp: '07:30:00' });

    await importDailyLogs([{ ...imported, notes: 'sin peso' }, { ...imported, weightKg: 82 }]);
    expect((await getDailyLog(DATE))?.weightTimestamp).toBe('07:30:00');

    await importDailyLogs([{ ...imported, weightKg: 91 }]);
    const log = await getDailyLog(DATE);
    expect(log?.weightKg).toBe(91);
    expect(log?.weightTimestamp).toBeUndefined();
  });

  it('restaura una copia completa en una app vacía', async () => {
    const sent = await saveSentDay();
    await db.dailyLogs.clear();
    await importDailyLogs([sent]);
    expect(await getDailyLog(DATE)).toEqual(sent);
  });
});

describe('datos de prueba', () => {
  const demo = [{ ...FULL_DAY, syncStatus: 'sent', createdAt: 'x', updatedAt: 'x' } as DailyLog];

  it('se cargan con la app vacía', async () => {
    expect(await insertDemoLogs(demo)).toBe(1);
    expect(await getDailyLog(DATE)).toMatchObject(FULL_DAY);
  });

  it('no tocan nada si ya hay registros', async () => {
    const real = await saveDailyLog({ date: DATE, wakeUpTime: '06:00' });
    expect(await insertDemoLogs(demo)).toBe(0);
    expect(await getDailyLog(DATE)).toEqual(real);
  });
});
