// 'modified': el día se envió, pero después cambió algún dato que recibe el estudio.
export type SyncStatus = 'draft' | 'ready' | 'sent' | 'modified' | 'error';

export type TabId = 'today' | 'history' | 'stats' | 'settings';

/** Los 4 hitos diarios que se pueden anotar con "Ahora" */
export type StampField = 'wakeUpTime' | 'firstMealTime' | 'lastMealTime' | 'sleepTime';

export interface DailyLog {
  date: string;                 // 'YYYY-MM-DD' (Primary Key)
  wakeUpTime?: string;          // 'HH:mm'
  firstMealTime?: string;       // 'HH:mm'
  lastMealTime?: string;        // 'HH:mm'
  sleepTime?: string;           // 'HH:mm' (puede ser '00:15', '01:30', etc.)
  weightKg?: number;            // ej. 100.00
  weightTimestamp?: string;     // ej. '07:38:55'
  notes?: string;               // ej. 'día de revisión 2'
  syncStatus: SyncStatus;
  sentAt?: string;              // ISO timestamp de confirmación de subida
  createdAt: string;
  updatedAt: string;
}

export interface GoogleFormEntryIds {
  date?: string;                // ej. 'entry.123456789'
  wakeUpTime?: string;
  firstMealTime?: string;
  lastMealTime?: string;
  sleepTime?: string;
  weightKg?: string;
  notes?: string;
}

export interface GoogleFormConfig {
  formResponseUrl: string;      // https://docs.google.com/forms/d/e/.../formResponse
  viewFormUrl: string;          // https://docs.google.com/forms/d/e/.../viewform
  entryIds: GoogleFormEntryIds;
}

export interface BackupState {
  lastBackupAt?: string;        // ISO timestamp de la última copia descargada
  snoozedUntil?: string;        // ISO timestamp hasta el que no se vuelve a recordar
}

export interface EatingWindowResult {
  minutes: number;
  hoursDecimal: number;
  formatted: string;
  isInvalid: boolean;
  crossesMidnight: boolean;     // la última ingesta fue ya en la madrugada siguiente
}

export interface MonthlySummary {
  yearMonth: string;            // 'YYYY-MM'
  label: string;                // 'Octubre 2026'
  totalDays: number;
  sentDays: number;
  avgWindowMinutes: number | null;
  firstWeightKg: number | null;
  lastWeightKg: number | null;
  weightDeltaKg: number | null;
  weightCount: number;
}

export type ErrorLogLevel = 'error' | 'warn';

export interface AppErrorLog {
  id?: number;                  // Auto-increment Primary Key en IndexedDB
  timestamp: string;            // ISO timestamp
  level: ErrorLogLevel;
  source: string;               // ej. 'vue:errorHandler', 'window:error', 'googleForms'
  message: string;
  stack?: string;
  context?: string;             // ej. 'tab=today'
  appVersion?: string;          // ausente en errores anteriores a la 1.4.0
}
