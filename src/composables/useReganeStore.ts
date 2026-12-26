import { computed, ref } from 'vue';
import type { AppErrorLog, DailyLog, GoogleFormConfig, SyncStatus, TabId } from '@/types/regane';
import {
  DEFAULT_GOOGLE_FORM_CONFIG,
  bulkUpsertDailyLogs,
  clearAllDatabaseData,
  clearErrorLogs,
  cloneGoogleFormConfig,
  deleteDailyLog,
  getAllDailyLogs,
  getAllErrorLogs,
  getGoogleFormConfig,
  saveDailyLog,
  saveGoogleFormConfig,
  updateDailyLogStatus,
} from '@/db';
import {
  getCurrentTimeHHmm,
  getTodayDateString,
  isMidnightCrossingSleep,
  shiftDateString,
} from '@/services/timeUtils';
import { subscribeErrorLogs } from '@/services/errorLogger';

export type StampField = 'wakeUpTime' | 'firstMealTime' | 'lastMealTime' | 'sleepTime';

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
const selectedDate = ref<string>(getTodayDateString());
const isLoaded = ref(false);
const isOnline = ref(typeof navigator !== 'undefined' ? navigator.onLine : true);
const shortcutNotice = ref<string | null>(null);

let listenersBound = false;

export function useReganeStore() {
  async function initStore() {
    if (!listenersBound && typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        isOnline.value = true;
      });
      window.addEventListener('offline', () => {
        isOnline.value = false;
      });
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

    const nowTime = getCurrentTimeHHmm();
    let targetDate = getTodayDateString();

    // Si se ficha "Dormir" entre 00:00 y 05:59 y ayer tiene actividad abierta sin hora de dormir,
    // asignar el registro de sueño al día anterior según la regla de cruce de medianoche.
    if (stampParam === 'sleepTime' && isMidnightCrossingSleep(nowTime)) {
      const yesterday = shiftDateString(targetDate, -1);
      const yesterdayLog = logs.value.find((l) => l.date === yesterday);
      if (yesterdayLog && !yesterdayLog.sleepTime && (yesterdayLog.wakeUpTime || yesterdayLog.firstMealTime)) {
        targetDate = yesterday;
      }
    }

    selectedDate.value = targetDate;
    activeTab.value = 'today';

    const existing = logs.value.find((l) => l.date === targetDate);
    const label = STAMP_FIELD_LABELS[stampParam];

    if (existing?.[stampParam]) {
      shortcutNotice.value = `${label} ya estaba anotado a las ${existing[stampParam]} (${targetDate}). Puedes editarlo si lo necesitas.`;
      return;
    }

    await upsertLog({
      date: targetDate,
      [stampParam]: nowTime,
    });
    shortcutNotice.value = `${label} registrado automáticamente a las ${nowTime}.`;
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
    selectedDate.value = getTodayDateString();
  }

  async function upsertLog(
    input: Partial<DailyLog> & { date: string },
    explicitStatus?: SyncStatus
  ): Promise<DailyLog> {
    const saved = await saveDailyLog(input, explicitStatus);
    await refreshLogs();
    return saved;
  }

  async function setLogStatus(
    date: string,
    status: SyncStatus,
    sentAt?: string
  ): Promise<DailyLog | undefined> {
    const updated = await updateDailyLogStatus(date, status, sentAt);
    await refreshLogs();
    return updated;
  }

  async function removeLog(date: string): Promise<void> {
    await deleteDailyLog(date);
    await refreshLogs();
  }

  async function importLogs(newLogs: DailyLog[]): Promise<number> {
    const count = await bulkUpsertDailyLogs(newLogs);
    await refreshLogs();
    return count;
  }

  async function updateFormConfig(next: GoogleFormConfig): Promise<void> {
    await saveGoogleFormConfig(next);
    formConfig.value = await getGoogleFormConfig();
  }

  function openDateInToday(date: string) {
    selectedDate.value = date;
    activeTab.value = 'today';
  }

  function goToToday() {
    selectedDate.value = getTodayDateString();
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
    () => logs.value.filter((l) => l.syncStatus === 'ready' || l.syncStatus === 'error').length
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
    setLogStatus,
    removeLog,
    importLogs,
    updateFormConfig,
    openDateInToday,
    goToToday,
    selectTab,
  };
}
