import Dexie, { type EntityTable } from 'dexie';
import type { AppErrorLog, DailyLog, GoogleFormConfig, SyncStatus } from '@/types/regane';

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

export function hasCoreMilestones(log: Partial<DailyLog>): boolean {
  return Boolean(log.wakeUpTime && log.firstMealTime && log.lastMealTime && log.sleepTime);
}

export function resolveSyncStatus(log: Partial<DailyLog>, currentStatus?: SyncStatus): SyncStatus {
  if (currentStatus === 'sent') {
    return 'sent';
  }
  if (currentStatus === 'error') {
    return 'error';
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

export async function saveDailyLog(
  input: Partial<DailyLog> & { date: string },
  explicitStatus?: SyncStatus
): Promise<DailyLog> {
  const existing = await db.dailyLogs.get(input.date);
  const now = new Date().toISOString();

  const merged: DailyLog = {
    date: input.date,
    wakeUpTime: input.wakeUpTime ?? existing?.wakeUpTime,
    firstMealTime: input.firstMealTime ?? existing?.firstMealTime,
    lastMealTime: input.lastMealTime ?? existing?.lastMealTime,
    sleepTime: input.sleepTime ?? existing?.sleepTime,
    weightKg: input.weightKg !== undefined ? input.weightKg : existing?.weightKg,
    weightTimestamp:
      input.weightTimestamp !== undefined ? input.weightTimestamp : existing?.weightTimestamp,
    notes: input.notes !== undefined ? input.notes : existing?.notes,
    syncStatus:
      explicitStatus ??
      resolveSyncStatus(
        {
          wakeUpTime: input.wakeUpTime ?? existing?.wakeUpTime,
          firstMealTime: input.firstMealTime ?? existing?.firstMealTime,
          lastMealTime: input.lastMealTime ?? existing?.lastMealTime,
          sleepTime: input.sleepTime ?? existing?.sleepTime,
        },
        input.syncStatus ?? existing?.syncStatus
      ),
    sentAt: input.sentAt !== undefined ? input.sentAt : existing?.sentAt,
    createdAt: existing?.createdAt ?? input.createdAt ?? now,
    updatedAt: now,
  };

  // Preserve explicit undefined clears passed by caller
  if ('wakeUpTime' in input && input.wakeUpTime === undefined) merged.wakeUpTime = undefined;
  if ('firstMealTime' in input && input.firstMealTime === undefined) merged.firstMealTime = undefined;
  if ('lastMealTime' in input && input.lastMealTime === undefined) merged.lastMealTime = undefined;
  if ('sleepTime' in input && input.sleepTime === undefined) merged.sleepTime = undefined;
  if ('weightKg' in input && input.weightKg === undefined) merged.weightKg = undefined;
  if ('weightTimestamp' in input && input.weightTimestamp === undefined) merged.weightTimestamp = undefined;
  if ('notes' in input && input.notes === undefined) merged.notes = undefined;

  if (!explicitStatus && merged.syncStatus !== 'sent' && merged.syncStatus !== 'error') {
    merged.syncStatus = hasCoreMilestones(merged) ? 'ready' : 'draft';
  }

  await db.dailyLogs.put(toPlainDailyLog(merged));
  return merged;
}

export async function updateDailyLogStatus(
  date: string,
  syncStatus: SyncStatus,
  sentAt?: string
): Promise<DailyLog | undefined> {
  const existing = await db.dailyLogs.get(date);
  if (!existing) return undefined;

  const updated: DailyLog = toPlainDailyLog({
    ...existing,
    syncStatus,
    sentAt: syncStatus === 'sent' ? sentAt ?? new Date().toISOString() : existing.sentAt,
    updatedAt: new Date().toISOString(),
  });

  await db.dailyLogs.put(updated);
  return updated;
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

export async function bulkUpsertDailyLogs(logs: DailyLog[]): Promise<number> {
  if (logs.length === 0) return 0;
  const plainLogs = logs.map(toPlainDailyLog);
  await db.dailyLogs.bulkPut(plainLogs);
  return plainLogs.length;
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

const MAX_ERROR_LOGS = 200;

export async function addErrorLog(entry: Omit<AppErrorLog, 'id'>): Promise<number | undefined> {
  const plain: Omit<AppErrorLog, 'id'> = {
    timestamp: String(entry.timestamp),
    level: entry.level,
    source: String(entry.source),
    message: String(entry.message),
    stack: entry.stack ? String(entry.stack) : undefined,
    context: entry.context ? String(entry.context) : undefined,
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
