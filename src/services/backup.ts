import type { BackupState, DailyLog, StampField, SyncStatus } from '@/types/regane';
import { hasCoreMilestones, type RestoreConflict } from '@/db';
import { isRealDate, minutesToHHmm, timeToMinutes } from '@/services/timeUtils';

const DAY_MS = 24 * 60 * 60 * 1000;
export const BACKUP_REMINDER_DAYS = 14;
export const BACKUP_SNOOZE_DAYS = 3;

export function isValidWeight(value: unknown): value is number {
  return typeof value === 'number' && value >= 20 && value <= 350;
}

export interface BackupReminder {
  /** Días desde la última copia, o null si nunca se ha guardado ninguna */
  daysSinceBackup: number | null;
}

/** Recuerda guardar una copia si hay cambios sin copiar y han pasado BACKUP_REMINDER_DAYS. */
export function getBackupReminder(
  logs: DailyLog[],
  { lastBackupAt, snoozedUntil }: BackupState,
  now = Date.now()
): BackupReminder | null {
  if (snoozedUntil && now < Date.parse(snoozedUntil)) return null;

  const lastBackup = lastBackupAt ? Date.parse(lastBackupAt) : null;
  const unsaved = logs.filter(
    (log) => lastBackup === null || !(Date.parse(log.updatedAt) <= lastBackup)
  );
  if (unsaved.length === 0) return null;

  const createdTimes = unsaved.map((log) => Date.parse(log.createdAt)).filter(Number.isFinite);
  const since = lastBackup ?? Math.min(now, ...createdTimes);
  const days = Math.floor((now - since) / DAY_MS);
  if (days < BACKUP_REMINDER_DAYS) return null;
  return { daysSinceBackup: lastBackup === null ? null : days };
}

const TIME_LABELS: Record<StampField, string> = {
  wakeUpTime: 'despertar',
  firstMealTime: 'primera ingesta',
  lastMealTime: 'última ingesta',
  sleepTime: 'dormir',
};
const TIME_FIELDS = Object.keys(TIME_LABELS) as StampField[];
const SYNC_STATUSES: SyncStatus[] = ['draft', 'ready', 'sent', 'modified', 'error'];

export interface ParsedBackup {
  logs: DailyLog[];
  /** Descripción de cada dato descartado, para enseñársela al usuario */
  issues: string[];
}

const isBlank = (value: unknown) => value === undefined || value === null || value === '';
const isoOrUndefined = (value: unknown) =>
  typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : undefined;

/**
 * Lee una copia en JSON. Un dato imposible se descarta sin perder el resto del día; un registro sin
 * fecha real se descarta entero. Lanza un error si el archivo no es una copia de la app.
 */
export function parseBackup(text: string): ParsedBackup {
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error('La copia no contiene una lista de registros');

  const issues: string[] = [];
  const now = new Date().toISOString();

  const logs = parsed.flatMap((item: unknown, index): DailyLog[] => {
    const raw = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    if (!isRealDate(raw.date)) {
      issues.push(`Registro ${index + 1}: fecha no válida (${String(raw.date ?? 'sin fecha')})`);
      return [];
    }
    const date = raw.date;
    const log: DailyLog = {
      date,
      syncStatus: 'draft',
      sentAt: isoOrUndefined(raw.sentAt),
      createdAt: isoOrUndefined(raw.createdAt) ?? now,
      // Vacía si no consta: no se puede dar por más reciente que lo que haya en la app
      updatedAt: isoOrUndefined(raw.updatedAt) ?? '',
    };
    let lostSubmittedData = false;

    for (const field of TIME_FIELDS) {
      if (isBlank(raw[field])) continue;
      const minutes = typeof raw[field] === 'string' ? timeToMinutes(raw[field]) : null;
      if (minutes === null) {
        issues.push(`${date}: ${TIME_LABELS[field]} (${String(raw[field])})`);
        lostSubmittedData = true;
      } else {
        log[field] = minutesToHHmm(minutes);
      }
    }

    if (isValidWeight(raw.weightKg)) {
      log.weightKg = raw.weightKg;
      if (typeof raw.weightTimestamp === 'string') log.weightTimestamp = raw.weightTimestamp;
    } else if (!isBlank(raw.weightKg)) {
      issues.push(`${date}: peso (${String(raw.weightKg)})`);
    }

    if (typeof raw.notes === 'string') {
      log.notes = raw.notes;
    } else if (!isBlank(raw.notes)) {
      issues.push(`${date}: observaciones`);
      lostSubmittedData = true;
    }

    const status = SYNC_STATUSES.find((s) => s === raw.syncStatus);
    if (status === 'sent' && lostSubmittedData) {
      // Lo que queda ya no coincide con lo que se envió
      log.syncStatus = 'modified';
    } else if (status === 'sent' || status === 'modified' || status === 'error') {
      log.syncStatus = status;
    } else {
      log.syncStatus = hasCoreMilestones(log) ? 'ready' : 'draft';
    }
    return [log];
  });

  return { logs, issues };
}

/** Explica al usuario qué cambiaría en un día al restaurar la copia. */
export function describeRestoreConflict({ changes }: RestoreConflict): string[] {
  const changedFields = new Set(changes.map((change) => change.field));
  const compare = (label: string, current: unknown, restored: unknown) =>
    `${label}: ahora ${current ?? 'vacío'}, en la copia ${restored ?? 'vacío'}`;
  const kg = (value?: string | number) =>
    value === undefined ? undefined : `${value.toLocaleString('es-ES')} kg`;

  return changes.flatMap(({ field, current, restored }) => {
    switch (field) {
      case 'notes':
        return [
          current
            ? 'observaciones: se cambian por las de la copia'
            : 'observaciones: ahora vacías, vuelven las de la copia',
        ];
      case 'weightKg':
        return [compare('peso', kg(current), kg(restored))];
      case 'weightTimestamp':
        return changedFields.has('weightKg') ? [] : [compare('hora del peso', current, restored)];
      case 'syncStatus':
        return ['el día quedará pendiente de reenviar'];
      case 'sentAt':
        return changedFields.has('syncStatus') ? [] : ['fecha de envío: vuelve la de la copia'];
      default:
        return [compare(TIME_LABELS[field], current, restored)];
    }
  });
}
