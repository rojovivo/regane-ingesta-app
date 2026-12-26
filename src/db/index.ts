import Dexie, { type EntityTable } from 'dexie';
import type {
  AppErrorLog,
  BackupState,
  DailyLog,
  GoogleFormConfig,
  StampField,
  SyncStatus,
} from '@/types/regane';
import { resolveStampDate, shiftDateString } from '@/services/timeUtils';

export const DEFAULT_GOOGLE_FORM_CONFIG: GoogleFormConfig = {
  viewFormUrl: '',
  formResponseUrl: '',
  entryIds: {
    date: 'entry.451678632',
    wakeUpTime: 'entry.1911435488',
    firstMealTime: 'entry.610916003',
    lastMealTime: 'entry.1301715307',
    sleepTime: 'entry.2038695758',
    weightKg: '',
    notes: 'entry.1138439840',
  },
};

interface AppSettingRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

class ReganeDatabase extends Dexie {
  dailyLogs!: EntityTable<DailyLog, 'date'>;
  appSettings!: EntityTable<AppSettingRecord, 'key'>;
  errorLogs!: EntityTable<AppErrorLog, 'id'>;

  constructor() {
    super('ReganeIngestaDB');
    this.version(1).stores({
      dailyLogs: 'date, syncStatus, updatedAt',
      appSettings: 'key',
    });
    this.version(2).stores({
      dailyLogs: 'date, syncStatus, updatedAt',
      appSettings: 'key',
      errorLogs: '++id, timestamp, level, source',
    });
  }
}

export const db = new ReganeDatabase();

const GOOGLE_FORM_CONFIG_KEY = 'googleFormConfig';
const BACKUP_STATE_KEY = 'backupState';

export function hasCoreMilestones(log: Partial<DailyLog>): boolean {
  return Boolean(log.wakeUpTime && log.firstMealTime && log.lastMealTime && log.sleepTime);
}

/** Campos que recibe el estudio. El peso queda fuera: es de seguimiento personal. */
const SUBMITTED_FIELDS = [
  'wakeUpTime',
  'firstMealTime',
  'lastMealTime',
  'sleepTime',
  'notes',
] as const satisfies ReadonlyArray<keyof DailyLog>;

export function hasSameSubmittedData(a: Partial<DailyLog>, b: Partial<DailyLog>): boolean {
  return SUBMITTED_FIELDS.every((field) => (a[field] || '') === (b[field] || ''));
}

function wasSubmitted(status?: SyncStatus): boolean {
  return status === 'sent' || status === 'modified';
}

export function resolveSyncStatus(log: Partial<DailyLog>, currentStatus?: SyncStatus): SyncStatus {
  if (currentStatus === 'sent' || currentStatus === 'modified' || currentStatus === 'error') {
    return currentStatus;
  }
  return hasCoreMilestones(log) ? 'ready' : 'draft';
}

export function createEmptyDailyLog(date: string): DailyLog {
  const now = new Date().toISOString();
  return {
    date,
    syncStatus: 'draft',
    createdAt: now,
    updatedAt: now,
  };
}

export async function getDailyLog(date: string): Promise<DailyLog | undefined> {
  return db.dailyLogs.get(date);
}

/**
 * Guarda los campos presentes en `input` (un `undefined` explícito borra el campo) y conserva el resto.
 * Lectura y escritura van en una transacción para que dos guardados simultáneos no se pisen.
 */
export async function saveDailyLog(
  input: Partial<DailyLog> & { date: string },
  explicitStatus?: SyncStatus
): Promise<DailyLog> {
  return db.transaction('rw', db.dailyLogs, async () => {
    const existing = await db.dailyLogs.get(input.date);
    const now = new Date().toISOString();

    const merged: DailyLog = {
      ...(existing ?? createEmptyDailyLog(input.date)),
      ...input,
      createdAt: existing?.createdAt ?? input.createdAt ?? now,
      updatedAt: now,
    };

    const editedAfterSending =
      existing?.syncStatus === 'sent' && !hasSameSubmittedData(existing, merged);
    merged.syncStatus =
      explicitStatus ??
      (editedAfterSending
        ? 'modified'
        : resolveSyncStatus(merged, input.syncStatus ?? existing?.syncStatus));

    const plain = toPlainDailyLog(merged);
    await db.dailyLogs.put(plain);
    return plain;
  });
}

export interface StampRequest {
  field: StampField;
  time: string;
  today: string;
  visibleDate: string;          // día que muestra la pantalla
  visibleTime?: string;         // hora que el usuario ve anotada en ese día
  followsToday: boolean;        // false: el usuario eligió visibleDate a propósito
  keepExisting: boolean;        // true: no sustituir nunca una hora anterior
}

/**
 * Anota una hora decidiendo el día con los datos guardados, no con los que muestra la pantalla:
 * otra ventana puede haberlos cambiado. Solo sustituye una hora si es la que el usuario veía.
 */
export async function stampDailyLog(
  request: StampRequest
): Promise<{ date: string; saved: boolean; existingTime?: string }> {
  const { field, time, today, visibleDate, visibleTime, followsToday, keepExisting } = request;
  return db.transaction('rw', db.dailyLogs, async () => {
    const candidates = await db.dailyLogs.bulkGet([
      today,
      shiftDateString(today, -1),
      visibleDate,
    ]);
    const stored = new Map(candidates.flatMap((log) => (log ? [[log.date, log] as const] : [])));

    const date = followsToday ? resolveStampDate(field, time, today, stored) : visibleDate;
    const existingTime = stored.get(date)?.[field];
    const replacesVisibleTime =
      !keepExisting && date === visibleDate && existingTime === visibleTime;
    if (existingTime && !replacesVisibleTime) return { date, saved: false, existingTime };

    await saveDailyLog({ date, [field]: time });
    return { date, saved: true };
  });
}

/**
 * Marca un día como enviado. `submitted` es lo que se abrió en el formulario: si el registro
 * cambió desde entonces, el estudio no tiene la última versión y el día queda como 'modified'.
 */
export async function markDailyLogSent(
  submitted: DailyLog,
  sentAt = new Date().toISOString()
): Promise<DailyLog | undefined> {
  return db.transaction('rw', db.dailyLogs, async () => {
    const existing = await db.dailyLogs.get(submitted.date);
    if (!existing) return undefined;

    const updated = toPlainDailyLog({
      ...existing,
      syncStatus: hasSameSubmittedData(existing, submitted) ? 'sent' : 'modified',
      sentAt,
      updatedAt: new Date().toISOString(),
    });
    await db.dailyLogs.put(updated);
    return updated;
  });
}

export async function deleteDailyLog(date: string): Promise<void> {
  await db.dailyLogs.delete(date);
}

export async function getAllDailyLogs(): Promise<DailyLog[]> {
  return db.dailyLogs.orderBy('date').reverse().toArray();
}

export function cloneGoogleFormConfig(config: GoogleFormConfig): GoogleFormConfig {
  return {
    viewFormUrl: config.viewFormUrl ?? '',
    formResponseUrl: config.formResponseUrl ?? '',
    entryIds: {
      date: config.entryIds?.date ?? '',
      wakeUpTime: config.entryIds?.wakeUpTime ?? '',
      firstMealTime: config.entryIds?.firstMealTime ?? '',
      lastMealTime: config.entryIds?.lastMealTime ?? '',
      sleepTime: config.entryIds?.sleepTime ?? '',
      weightKg: config.entryIds?.weightKg ?? '',
      notes: config.entryIds?.notes ?? '',
    },
  };
}

function toPlainDailyLog(log: DailyLog): DailyLog {
  return {
    date: String(log.date),
    wakeUpTime: log.wakeUpTime || undefined,
    firstMealTime: log.firstMealTime || undefined,
    lastMealTime: log.lastMealTime || undefined,
    sleepTime: log.sleepTime || undefined,
    weightKg:
      typeof log.weightKg === 'number' && !Number.isNaN(log.weightKg)
        ? Number(log.weightKg)
        : undefined,
    weightTimestamp: log.weightTimestamp || undefined,
    notes: log.notes || undefined,
    syncStatus: log.syncStatus,
    sentAt: log.sentAt || undefined,
    createdAt: String(log.createdAt),
    updatedAt: String(log.updatedAt),
  };
}

/**
 * Combina un registro importado con el que ya hubiera ese día: lo importado solo aporta los campos
 * que trae, nunca borra. Si el resultado difiere de lo que ya se envió, queda como 'modified'.
 */
export function mergeImportedLog(existing: DailyLog | undefined, imported: DailyLog): DailyLog {
  const incoming = toPlainDailyLog(imported);
  if (!existing) {
    return {
      ...incoming,
      syncStatus: resolveSyncStatus(incoming, incoming.syncStatus),
      updatedAt: incoming.updatedAt || new Date().toISOString(),
    };
  }

  const definedFields = Object.fromEntries(
    Object.entries(incoming).filter(([, value]) => value !== undefined)
  ) as Partial<DailyLog>;
  const merged: DailyLog = {
    ...existing,
    ...definedFields,
    // Peso y hora son una misma medición: un peso nuevo no hereda la hora del anterior
    weightTimestamp:
      incoming.weightKg === undefined
        ? existing.weightTimestamp
        : incoming.weightKg === existing.weightKg
          ? (incoming.weightTimestamp ?? existing.weightTimestamp)
          : incoming.weightTimestamp,
    createdAt: existing.createdAt,
    updatedAt: new Date().toISOString(),
  };

  const submittedVersions = [existing, incoming].filter((l) => wasSubmitted(l.syncStatus));
  if (submittedVersions.length === 0) {
    merged.syncStatus = resolveSyncStatus(merged);
  } else {
    const matchesSubmitted = submittedVersions.every(
      (l) => l.syncStatus === 'sent' && hasSameSubmittedData(l, merged)
    );
    merged.syncStatus = matchesSubmitted ? 'sent' : 'modified';
  }
  return merged;
}

export async function importDailyLogs(logs: DailyLog[]): Promise<number> {
  if (logs.length === 0) return 0;
  return db.transaction('rw', db.dailyLogs, async () => {
    for (const log of logs) {
      const existing = await db.dailyLogs.get(log.date);
      await db.dailyLogs.put(toPlainDailyLog(mergeImportedLog(existing, log)));
    }
    return logs.length;
  });
}

const RESTORABLE_FIELDS = [
  ...SUBMITTED_FIELDS,
  'weightKg',
  'weightTimestamp',
  'syncStatus',
  'sentAt',
] as const satisfies ReadonlyArray<keyof DailyLog>;

export interface RestoreChange {
  field: (typeof RESTORABLE_FIELDS)[number];
  current?: string | number;
  restored?: string | number;
}

/** Día modificado en la app después de la copia, con lo que cambiaría al restaurarla */
export interface RestoreConflict {
  date: string;
  changes: RestoreChange[];
}

function listRestoreChanges(existing: DailyLog, merged: DailyLog): RestoreChange[] {
  return RESTORABLE_FIELDS.flatMap((field): RestoreChange[] => {
    const current = existing[field] || undefined;
    const restored = merged[field] || undefined;
    if (current === restored) return [];
    // Del envío solo importa lo que se pierde: que un día incompleto pase a estar listo no lo es
    if (field === 'syncStatus' && current !== 'sent') return [];
    if (field === 'sentAt' && !current) return [];
    return [{ field, current, restored }];
  });
}

async function findRestoreConflicts(logs: DailyLog[]): Promise<RestoreConflict[]> {
  const conflicts: RestoreConflict[] = [];
  for (const date of [...new Set(logs.map((log) => log.date))].sort()) {
    const existing = await db.dailyLogs.get(date);
    if (!existing) continue;
    const imported = logs.filter((log) => log.date === date);
    // Sin fecha de modificación no se puede saber si la copia es más reciente: se avisa
    const editedLater = imported.some(
      (log) => !(Date.parse(log.updatedAt) >= Date.parse(existing.updatedAt))
    );
    if (!editedLater) continue;
    const changes = listRestoreChanges(existing, imported.reduce(mergeImportedLog, existing));
    if (changes.length > 0) conflicts.push({ date, changes });
  }
  return conflicts;
}

/**
 * Restaura una copia salvo que cambie días modificados después: entonces no escribe nada y devuelve
 * los conflictos. Para seguir adelante hay que pasarlos en `accepted`; si los datos han cambiado
 * desde que el usuario los vio, se devuelven los nuevos.
 */
export async function restoreDailyLogs(
  logs: DailyLog[],
  accepted: RestoreConflict[] = []
): Promise<{ count: number; conflicts: RestoreConflict[] }> {
  return db.transaction('rw', db.dailyLogs, async () => {
    const conflicts = await findRestoreConflicts(logs);
    if (conflicts.length > 0 && JSON.stringify(conflicts) !== JSON.stringify(accepted)) {
      return { count: 0, conflicts };
    }
    return { count: await importDailyLogs(logs), conflicts: [] };
  });
}

export async function getGoogleFormConfig(): Promise<GoogleFormConfig> {
  const record = await db.appSettings.get(GOOGLE_FORM_CONFIG_KEY);
  if (!record || !record.value) {
    return cloneGoogleFormConfig(DEFAULT_GOOGLE_FORM_CONFIG);
  }
  const saved = record.value as Partial<GoogleFormConfig>;
  const savedIds = saved.entryIds ?? {};
  const hasAnySavedId = Object.values(savedIds).some((v) => Boolean(v && v.trim()));

  return cloneGoogleFormConfig({
    viewFormUrl: saved.viewFormUrl ?? '',
    formResponseUrl: saved.formResponseUrl ?? '',
    entryIds: hasAnySavedId
      ? { ...DEFAULT_GOOGLE_FORM_CONFIG.entryIds, ...savedIds }
      : { ...DEFAULT_GOOGLE_FORM_CONFIG.entryIds },
  });
}

export async function saveGoogleFormConfig(config: GoogleFormConfig): Promise<void> {
  const plain = cloneGoogleFormConfig(config);
  await db.appSettings.put({
    key: GOOGLE_FORM_CONFIG_KEY,
    value: {
      viewFormUrl: plain.viewFormUrl.trim(),
      formResponseUrl: plain.formResponseUrl.trim(),
      entryIds: plain.entryIds,
    },
    updatedAt: new Date().toISOString(),
  });
}

export async function getBackupState(): Promise<BackupState> {
  const record = await db.appSettings.get(BACKUP_STATE_KEY);
  return (record?.value as BackupState | undefined) ?? {};
}

export async function saveBackupState(state: BackupState): Promise<void> {
  await db.appSettings.put({
    key: BACKUP_STATE_KEY,
    value: { ...state },
    updatedAt: new Date().toISOString(),
  });
}

const MAX_ERROR_LOGS = 200;

export async function addErrorLog(entry: Omit<AppErrorLog, 'id'>): Promise<number | undefined> {
  const plain: Omit<AppErrorLog, 'id'> = {
    timestamp: String(entry.timestamp),
    level: entry.level,
    source: String(entry.source),
    message: String(entry.message),
    stack: entry.stack ? String(entry.stack) : undefined,
    context: entry.context ? String(entry.context) : undefined,
    appVersion: entry.appVersion,
  };

  const id = await db.errorLogs.add(plain);

  // Mantener acotado el histórico a los últimos MAX_ERROR_LOGS registros
  const total = await db.errorLogs.count();
  if (total > MAX_ERROR_LOGS) {
    const excess = total - MAX_ERROR_LOGS;
    const oldest = await db.errorLogs.orderBy('id').limit(excess).primaryKeys();
    await db.errorLogs.bulkDelete(oldest);
  }

  return id;
}

export async function getAllErrorLogs(): Promise<AppErrorLog[]> {
  return db.errorLogs.orderBy('id').reverse().toArray();
}

export async function clearErrorLogs(): Promise<void> {
  await db.errorLogs.clear();
}

export async function clearAllDatabaseData(): Promise<void> {
  await db.transaction('rw', db.dailyLogs, db.appSettings, db.errorLogs, async () => {
    await db.dailyLogs.clear();
    await db.appSettings.clear();
    await db.errorLogs.clear();
  });
}
