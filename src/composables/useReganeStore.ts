import { computed, ref } from 'vue';
import type {
  AppErrorLog,
  BackupState,
  DailyLog,
  GoogleFormConfig,
  StampField,
  SyncStatus,
  TabId,
} from '@/types/regane';
import {
  DEFAULT_GOOGLE_FORM_CONFIG,
  clearAllDatabaseData,
  clearErrorLogs,
  cloneGoogleFormConfig,
  deleteDailyLog,
  getAllDailyLogs,
  getAllErrorLogs,
  getBackupState,
  getGoogleFormConfig,
  markDailyLogSent,
  restoreDailyLogs,
  saveBackupState,
  saveDailyLog,
  saveGoogleFormConfig,
  stampDailyLog,
  type RestoreConflict,
} from '@/db';
import {
  getCurrentTimeHHmm,
  getTodayDateString,
  formatDateHeading,
  shouldReturnToToday,
} from '@/services/timeUtils';
import { BACKUP_SNOOZE_DAYS, getBackupReminder } from '@/services/backup';
import { downloadFile } from '@/services/downloadFile';
import { subscribeErrorLogs } from '@/services/errorLogger';

const STAMP_FIELD_LABELS: Record<StampField, string> = {
  wakeUpTime: 'Despertar',
  firstMealTime: 'Primera ingesta',
  lastMealTime: 'Última ingesta',
  sleepTime: 'Dormir',
};

const logs = ref<DailyLog[]>([]);
const errorLogs = ref<AppErrorLog[]>([]);
const formConfig = ref<GoogleFormConfig>(cloneGoogleFormConfig(DEFAULT_GOOGLE_FORM_CONFIG));
const activeTab = ref<TabId>('today');
const todayDate = ref<string>(getTodayDateString());
const selectedDate = ref<string>(todayDate.value);
// Registro tal y como se abrió en el formulario, a la espera de que el usuario confirme el envío
const pendingConfirmation = ref<DailyLog | null>(null);
const backupState = ref<BackupState>({});
// true: el navegador se compromete a no borrar los datos si falta espacio
const isStoragePersisted = ref(false);
const isLoaded = ref(false);
const isOnline = ref(typeof navigator !== 'undefined' ? navigator.onLine : true);
const shortcutNotice = ref<string | null>(null);

// false cuando el usuario ha elegido a propósito otro día
let followsToday = true;
// El día cambió con la app abierta y falta saltar a hoy
let rolloverPending = false;
let hiddenSince: { time: number; date: string } | null = null;
let listenersBound = false;
let persistenceRequested = false;

const DAY_CHECK_INTERVAL_MS = 30_000;

export function needsSending(status: SyncStatus): boolean {
  return status === 'ready' || status === 'modified' || status === 'error';
}

export function useReganeStore() {
  async function initStore() {
    if (!listenersBound && typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        isOnline.value = true;
      });
      window.addEventListener('offline', () => {
        isOnline.value = false;
      });
      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.setInterval(checkDayChange, DAY_CHECK_INTERVAL_MS);
      subscribeErrorLogs(() => {
        void refreshErrorLogs();
      });
      listenersBound = true;
    }

    const [allLogs, cfg, storedErrors, storedBackupState] = await Promise.all([
      getAllDailyLogs(),
      getGoogleFormConfig(),
      getAllErrorLogs(),
      getBackupState(),
    ]);
    logs.value = allLogs;
    formConfig.value = cfg;
    errorLogs.value = storedErrors;
    backupState.value = storedBackupState;
    if (allLogs.length > 0) void requestPersistentStorage();
    isLoaded.value = true;

    await processShortcutFromUrl();
  }

  /** Se pide cuando ya hay algo que proteger: algunos navegadores preguntan al usuario. */
  async function requestPersistentStorage() {
    if (persistenceRequested || !navigator.storage?.persist) return;
    persistenceRequested = true;
    try {
      isStoragePersisted.value =
        (await navigator.storage.persisted()) || (await navigator.storage.persist());
    } catch {
      isStoragePersisted.value = false;
    }
  }

  async function updateBackupState(state: BackupState) {
    await saveBackupState(state);
    backupState.value = state;
  }

  async function downloadBackup(): Promise<number> {
    // La marca es anterior a la lectura: un cambio simultáneo queda como pendiente de copiar
    const lastBackupAt = new Date().toISOString();
    await refreshLogs();
    downloadFile(
      JSON.stringify(logs.value, null, 2),
      'application/json',
      `regane-copia-${getTodayDateString()}.json`
    );
    await updateBackupState({ lastBackupAt });
    return logs.value.length;
  }

  async function snoozeBackupReminder() {
    const until = new Date();
    until.setDate(until.getDate() + BACKUP_SNOOZE_DAYS);
    await updateBackupState({ ...backupState.value, snoozedUntil: until.toISOString() });
  }

  function isAwaitingConfirmation(): boolean {
    return pendingConfirmation.value?.date === selectedDate.value;
  }

  /** Cambio de día con la app a la vista: espera a que el usuario termine de escribir. */
  function checkDayChange() {
    if (document.visibilityState === 'hidden') return;
    const today = getTodayDateString();
    if (today !== todayDate.value) {
      todayDate.value = today;
      rolloverPending = followsToday;
    }
    if (!rolloverPending || isAwaitingConfirmation()) return;
    const isEditing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');
    if (!isEditing) selectToday();
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      hiddenSince = { time: Date.now(), date: getTodayDateString() };
      return;
    }
    // Otra ventana puede haber cambiado los datos mientras tanto
    void refreshLogs();

    const hidden = hiddenSince;
    hiddenSince = null;
    if (!hidden) {
      checkDayChange();
      return;
    }

    const today = getTodayDateString();
    const dayChanged = hidden.date !== today;
    todayDate.value = today;
    if (
      shouldReturnToToday({
        hiddenMs: Date.now() - hidden.time,
        dayChanged,
        followsToday,
        awaitingConfirmation: isAwaitingConfirmation(),
      })
    ) {
      selectToday();
    } else if (dayChanged) {
      // checkDayChange lo hará cuando se resuelva la confirmación pendiente
      rolloverPending = followsToday;
    }
  }

  function selectDate(date: string) {
    todayDate.value = getTodayDateString();
    selectedDate.value = date;
    followsToday = date === todayDate.value;
    rolloverPending = false;
  }

  function selectToday() {
    selectDate(getTodayDateString());
  }

  /**
   * Anota la hora actual. Si el usuario no ha elegido otro día, el destino se recalcula al pulsar:
   * la app puede llevar abierta desde ayer. Nunca pisa una hora que no estuviera a la vista.
   */
  async function stampNow(
    field: StampField,
    { keepExisting = false } = {}
  ): Promise<{ saved: boolean }> {
    const time = getCurrentTimeHHmm();
    const visibleDate = selectedDate.value;
    const { date, saved, existingTime } = await stampDailyLog({
      field,
      time,
      today: getTodayDateString(),
      visibleDate,
      visibleTime: logsByDate.value.get(visibleDate)?.[field],
      followsToday,
      keepExisting,
    });
    await refreshLogs();

    if (date !== visibleDate && selectedDate.value === visibleDate) {
      selectDate(date);
      // Es un salto automático, no una elección del usuario
      followsToday = true;
    }

    const label = STAMP_FIELD_LABELS[field];
    const dayLabel = formatDateHeading(date);
    if (!saved) {
      shortcutNotice.value = `${label} ya estaba anotado a las ${existingTime} (${dayLabel}). Puedes editarlo si lo necesitas.`;
    } else if (keepExisting || date !== visibleDate) {
      shortcutNotice.value = `${label} registrado a las ${time} (${dayLabel}).`;
    } else {
      shortcutNotice.value = null;
    }
    return { saved };
  }

  function isValidStampField(value: string | null): value is StampField {
    return (
      value === 'wakeUpTime' ||
      value === 'firstMealTime' ||
      value === 'lastMealTime' ||
      value === 'sleepTime'
    );
  }

  async function processShortcutFromUrl() {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const stampParam = params.get('stamp');
    if (!isValidStampField(stampParam)) return;

    // Limpiar el parámetro ?stamp= inmediatamente para evitar dobles registros al recargar
    params.delete('stamp');
    const remaining = params.toString();
    const cleanUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);

    activeTab.value = 'today';
    await stampNow(stampParam, { keepExisting: true });
  }

  function clearShortcutNotice() {
    shortcutNotice.value = null;
  }

  async function refreshLogs() {
    logs.value = await getAllDailyLogs();
  }

  async function refreshErrorLogs() {
    errorLogs.value = await getAllErrorLogs();
  }

  async function wipeErrorLogs() {
    await clearErrorLogs();
    errorLogs.value = [];
  }

  async function resetAllData() {
    await clearAllDatabaseData();
    logs.value = [];
    errorLogs.value = [];
    formConfig.value = cloneGoogleFormConfig(DEFAULT_GOOGLE_FORM_CONFIG);
    backupState.value = {};
    pendingConfirmation.value = null;
    selectToday();
  }

  async function upsertLog(
    input: Partial<DailyLog> & { date: string },
    explicitStatus?: SyncStatus
  ): Promise<DailyLog> {
    const saved = await saveDailyLog(input, explicitStatus);
    void requestPersistentStorage();
    await refreshLogs();
    return saved;
  }

  async function markSent(submitted: DailyLog): Promise<DailyLog | undefined> {
    const updated = await markDailyLogSent(submitted);
    await refreshLogs();
    return updated;
  }

  async function removeLog(date: string): Promise<void> {
    await deleteDailyLog(date);
    if (pendingConfirmation.value?.date === date) pendingConfirmation.value = null;
    await refreshLogs();
  }

  /** Si devuelve conflictos, no se ha restaurado nada: falta que el usuario los acepte. */
  async function restoreLogs(
    newLogs: DailyLog[],
    accepted?: RestoreConflict[]
  ): Promise<{ count: number; conflicts: RestoreConflict[] }> {
    const wasEmpty = (await getAllDailyLogs()).length === 0;
    const { count, conflicts } = await restoreDailyLogs(newLogs, accepted);
    await refreshLogs();
    // En una app vacía, todo lo que hay ahora ya está en el archivo restaurado
    if (wasEmpty && count > 0) await updateBackupState({ lastBackupAt: new Date().toISOString() });
    if (count > 0) void requestPersistentStorage();
    return { count, conflicts };
  }

  async function updateFormConfig(next: GoogleFormConfig): Promise<void> {
    await saveGoogleFormConfig(next);
    formConfig.value = await getGoogleFormConfig();
  }

  function openDateInToday(date: string) {
    selectDate(date);
    activeTab.value = 'today';
  }

  function goToToday() {
    selectToday();
    activeTab.value = 'today';
  }

  function selectTab(tab: TabId) {
    if (tab === 'today') {
      goToToday();
      return;
    }
    activeTab.value = tab;
  }

  const pendingSyncCount = computed(
    () => logs.value.filter((l) => needsSending(l.syncStatus)).length
  );

  const backupReminder = computed(() => {
    // todayDate hace que se reevalúe al cambiar el día con la app abierta
    void todayDate.value;
    return getBackupReminder(logs.value, backupState.value);
  });

  const logsByDate = computed(() => {
    const map = new Map<string, DailyLog>();
    for (const log of logs.value) {
      map.set(log.date, log);
    }
    return map;
  });

  return {
    logs,
    errorLogs,
    logsByDate,
    formConfig,
    activeTab,
    selectedDate,
    todayDate,
    pendingConfirmation,
    isLoaded,
    isOnline,
    pendingSyncCount,
    shortcutNotice,
    backupState,
    backupReminder,
    isStoragePersisted,
    downloadBackup,
    snoozeBackupReminder,
    initStore,
    clearShortcutNotice,
    refreshLogs,
    refreshErrorLogs,
    wipeErrorLogs,
    resetAllData,
    upsertLog,
    markSent,
    stampNow,
    selectDate,
    removeLog,
    restoreLogs,
    updateFormConfig,
    openDateInToday,
    goToToday,
    selectTab,
  };
}
