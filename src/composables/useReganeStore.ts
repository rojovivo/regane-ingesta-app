import { computed, ref } from 'vue';
import type {
  AppErrorLog,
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
  getGoogleFormConfig,
  importDailyLogs,
  insertDemoLogs,
  markDailyLogSent,
  saveDailyLog,
  saveGoogleFormConfig,
  stampDailyLog,
} from '@/db';
import {
  getCurrentTimeHHmm,
  getTodayDateString,
  formatDateHeading,
  shouldReturnToToday,
} from '@/services/timeUtils';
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
const isLoaded = ref(false);
const isOnline = ref(typeof navigator !== 'undefined' ? navigator.onLine : true);
const shortcutNotice = ref<string | null>(null);

// false cuando el usuario ha elegido a propósito otro día
let followsToday = true;
// El día cambió con la app abierta y falta saltar a hoy
let rolloverPending = false;
let hiddenSince: { time: number; date: string } | null = null;
let listenersBound = false;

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

    const [allLogs, cfg, storedErrors] = await Promise.all([
      getAllDailyLogs(),
      getGoogleFormConfig(),
      getAllErrorLogs(),
    ]);
    logs.value = allLogs;
    formConfig.value = cfg;
    errorLogs.value = storedErrors;
    isLoaded.value = true;

    await processShortcutFromUrl();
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
    pendingConfirmation.value = null;
    selectToday();
  }

  async function upsertLog(
    input: Partial<DailyLog> & { date: string },
    explicitStatus?: SyncStatus
  ): Promise<DailyLog> {
    const saved = await saveDailyLog(input, explicitStatus);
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

  async function importLogs(newLogs: DailyLog[]): Promise<number> {
    const count = await importDailyLogs(newLogs);
    await refreshLogs();
    return count;
  }

  async function loadDemoLogs(demoLogs: DailyLog[]): Promise<number> {
    const count = await insertDemoLogs(demoLogs);
    await refreshLogs();
    return count;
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
    loadDemoLogs,
    removeLog,
    importLogs,
    updateFormConfig,
    openDateInToday,
    goToToday,
    selectTab,
  };
}
