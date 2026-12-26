import { beforeEach, describe, expect, it } from 'vitest';
import {
  db,
  getDailyLog,
  importDailyLogs,
  markDailyLogSent,
  restoreDailyLogs,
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

describe('restaurar sobre datos más recientes', () => {
  const OLD = '2020-01-01T00:00:00.000Z';
  const NEW = '2100-01-01T00:00:00.000Z';
  const copyOf = (log: DailyLog, changes: Partial<DailyLog> = {}): DailyLog => ({
    ...log,
    updatedAt: OLD,
    ...changes,
  });

  it('avisa sin escribir nada, tampoco en los días sin conflicto', async () => {
    const current = await saveDailyLog({ ...FULL_DAY, lastMealTime: '21:30' });
    const copy = [copyOf(current, { lastMealTime: '20:00' }), copyOf(current, { date: '2026-12-02' })];

    expect(await restoreDailyLogs(copy)).toEqual({
      count: 0,
      conflicts: [
        { date: DATE, changes: [{ field: 'lastMealTime', current: '21:30', restored: '20:00' }] },
      ],
    });
    expect(await db.dailyLogs.toArray()).toEqual([current]);
  });

  it('restaura todo si se aceptan los conflictos', async () => {
    const current = await saveDailyLog({ ...FULL_DAY, lastMealTime: '21:30', notes: 'nueva' });
    const copy = [
      copyOf(current, { lastMealTime: '20:00', notes: undefined }),
      copyOf(current, { date: '2026-12-02' }),
    ];
    const { conflicts } = await restoreDailyLogs(copy);

    expect(await restoreDailyLogs(copy, conflicts)).toEqual({ count: 2, conflicts: [] });
    expect(await getDailyLog(DATE)).toMatchObject({ lastMealTime: '20:00', notes: 'nueva' });
    expect(await getDailyLog('2026-12-02')).toBeDefined();
  });

  it('vuelve a avisar si los datos cambian antes de confirmar', async () => {
    const current = await saveDailyLog({ ...FULL_DAY, lastMealTime: '21:30' });
    const copy = [copyOf(current, { lastMealTime: '20:00' })];
    const { conflicts } = await restoreDailyLogs(copy);
    await saveDailyLog({ date: DATE, lastMealTime: '22:15' });

    const second = await restoreDailyLogs(copy, conflicts);
    expect(second.conflicts[0].changes[0].current).toBe('22:15');
    expect((await getDailyLog(DATE))?.lastMealTime).toBe('22:15');
  });

  it('avisa si volvería un dato que se había borrado', async () => {
    const copy = [copyOf(await saveDailyLog(FULL_DAY))];
    await saveDailyLog({ date: DATE, sleepTime: undefined });
    expect((await restoreDailyLogs(copy)).conflicts[0].changes).toEqual([
      { field: 'sleepTime', current: undefined, restored: '23:30' },
    ]);
  });

  it('avisa si un día ya reenviado volvería a quedar pendiente', async () => {
    const sent = await saveSentDay();
    const copy = [copyOf(sent, { syncStatus: 'modified', sentAt: OLD })];
    expect((await restoreDailyLogs(copy)).conflicts[0].changes).toEqual([
      { field: 'syncStatus', current: 'sent', restored: 'modified' },
      { field: 'sentAt', current: sent.sentAt, restored: OLD },
    ]);
  });

  it('no avisa si la copia no cambia nada, solo le faltan datos o es más reciente', async () => {
    const sent = await saveSentDay();
    const noConflict = { count: 1, conflicts: [] };
    expect(await restoreDailyLogs([copyOf(sent)])).toEqual(noConflict);
    expect(
      await restoreDailyLogs([copyOf(sent, { notes: undefined, syncStatus: 'ready', sentAt: undefined })])
    ).toEqual(noConflict);
    expect(await restoreDailyLogs([copyOf(sent, { notes: 'otra', updatedAt: NEW })])).toEqual(
      noConflict
    );
    expect((await getDailyLog(DATE))?.notes).toBe('otra');
  });

  it('avisa si en la copia no consta cuándo se modificó el día', async () => {
    const current = await saveDailyLog(FULL_DAY);
    const undated = copyOf(current, { wakeUpTime: '06:00', updatedAt: '' });
    expect((await restoreDailyLogs([undated])).conflicts).toHaveLength(1);

    await db.dailyLogs.clear();
    expect((await restoreDailyLogs([undated])).count).toBe(1);
    expect(Date.parse((await getDailyLog(DATE))!.updatedAt)).not.toBeNaN();
  });
});
