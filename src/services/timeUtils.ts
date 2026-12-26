import type { DailyLog, EatingWindowResult, MonthlySummary, StampField } from '@/types/regane';

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function getTodayDateString(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function shiftDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

/** 'YYYY-MM-DD' que existe en el calendario (rechaza 2026-02-31) */
export function isRealDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    shiftDateString(value, 0) === value
  );
}

export function getCurrentTimeHHmm(): string {
  const now = new Date();
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

export function getCurrentTimeHHmmss(): string {
  const now = new Date();
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
}

export function timeToMinutes(time?: string): number | null {
  if (!time) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

export function minutesToDurationLabel(totalMinutes: number): string {
  const abs = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${h}h ${pad2(m)}m`;
}

/**
 * Regla de negocio: Ventana de ingesta = lastMealTime - firstMealTime.
 * Una última ingesta entre 00:00 y 05:59 anterior a la primera es de la madrugada siguiente.
 */
export function calculateEatingWindow(
  firstMealTime?: string,
  lastMealTime?: string
): EatingWindowResult | null {
  const firstMin = timeToMinutes(firstMealTime);
  const lastMin = timeToMinutes(lastMealTime);
  if (firstMin === null || lastMin === null) return null;

  const crossesMidnight = lastMin < firstMin && isMidnightCrossingSleep(lastMealTime);
  const diff = lastMin - firstMin + (crossesMidnight ? 24 * 60 : 0);
  if (diff < 0) {
    return {
      minutes: diff,
      hoursDecimal: Number((diff / 60).toFixed(2)),
      formatted: 'Revisar horas',
      isInvalid: true,
      crossesMidnight: false,
    };
  }

  return {
    minutes: diff,
    hoursDecimal: Number((diff / 60).toFixed(2)),
    formatted: minutesToDurationLabel(diff),
    isInvalid: false,
    crossesMidnight,
  };
}

/** A partir de esta ventana, una última ingesta de madrugada parece más una errata que un dato real. */
const SUSPICIOUS_WINDOW_MINUTES = 18 * 60;

/**
 * Regla anti-erratas: Si lastMealTime < 12:00 (ej. 09:45), sugerir +12h (21:45).
 * Es solo un aviso: la hora puede ser correcta. Una ingesta de madrugada plausible no lo muestra.
 */
export function detectLastMealTypo(
  lastMealTime?: string,
  firstMealTime?: string
): { suggestedTime: string; message: string } | null {
  const mins = timeToMinutes(lastMealTime);
  if (mins === null) return null;
  if (mins >= 12 * 60) return null;

  const window = calculateEatingWindow(firstMealTime, lastMealTime);
  if (window?.crossesMidnight && window.minutes < SUSPICIOUS_WINDOW_MINUTES) return null;

  const hours = Math.floor(mins / 60);
  const minutes = mins % 60;
  const suggestedHours = hours + 12;
  const suggestedTime = `${pad2(suggestedHours)}:${pad2(minutes)}`;
  return {
    suggestedTime,
    message: `¿Quisiste decir ${suggestedTime}?`,
  };
}

/**
 * Regla de cruce de medianoche en sueño: 00:00 a 05:59 pertenece al DailyLog del día en curso.
 */
export function isMidnightCrossingSleep(sleepTime?: string): boolean {
  const mins = timeToMinutes(sleepTime);
  if (mins === null) return false;
  return mins >= 0 && mins <= 5 * 60 + 59;
}

/**
 * Día al que pertenece un "Ahora". Última ingesta y dormir, de madrugada, cierran el día anterior
 * si este tiene actividad y el nuevo aún no ha empezado (sin hora de despertar).
 */
export function resolveStampDate(
  field: StampField,
  time: string,
  today: string,
  logsByDate: ReadonlyMap<string, DailyLog>
): string {
  const closesTheDay = field === 'lastMealTime' || field === 'sleepTime';
  if (!closesTheDay || !isMidnightCrossingSleep(time)) return today;
  if (logsByDate.get(today)?.wakeUpTime) return today;

  const yesterday = shiftDateString(today, -1);
  const yesterdayLog = logsByDate.get(yesterday);
  return yesterdayLog?.wakeUpTime || yesterdayLog?.firstMealTime ? yesterday : today;
}

/** Tras este tiempo en segundo plano se entiende que el usuario empieza una sesión nueva. */
const NEW_SESSION_MS = 60 * 60 * 1000;

/**
 * Decide si al volver a la app hay que saltar a hoy en lugar de seguir en el día que se veía.
 * Una vuelta rápida con un envío sin confirmar no salta, para no perder la pregunta de confirmación.
 */
export function shouldReturnToToday(params: {
  hiddenMs: number;
  dayChanged: boolean;
  followsToday: boolean;
  awaitingConfirmation: boolean;
}): boolean {
  const { hiddenMs, dayChanged, followsToday, awaitingConfirmation } = params;
  if (hiddenMs >= NEW_SESSION_MS) return followsToday || dayChanged;
  return followsToday && dayChanged && !awaitingConfirmation;
}

/**
 * Calcula tiempo despierto teniendo en cuenta cruce de medianoche en sleepTime.
 */
export function calculateAwakeMinutes(wakeUpTime?: string, sleepTime?: string): number | null {
  const wakeMin = timeToMinutes(wakeUpTime);
  const sleepMin = timeToMinutes(sleepTime);
  if (wakeMin === null || sleepMin === null) return null;

  const adjustedSleep = isMidnightCrossingSleep(sleepTime) || sleepMin < wakeMin
    ? sleepMin + 24 * 60
    : sleepMin;
  return adjustedSleep - wakeMin;
}

export function formatDateHeading(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const formatted = new Intl.DateTimeFormat('es-ES', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(dt);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

/** 'YYYY-MM-DD' → "26 dic 2026" */
export function formatDayMonthYear(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(y, m - 1, d));
}

export function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const formatted = new Intl.DateTimeFormat('es-ES', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  }).format(dt);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatMonthLabel(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const dt = new Date(y, m - 1, 1);
  const formatted = new Intl.DateTimeFormat('es-ES', {
    month: 'long',
    year: 'numeric',
  }).format(dt);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function getCurrentYearMonth(): string {
  return getTodayDateString().slice(0, 7);
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const dt = new Date(y, m - 1 + deltaMonths, 1);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`;
}

/**
 * Resumen mensual automático: diferencia entre el primer y último pesaje del mes.
 */
export function calculateMonthlySummaries(logs: DailyLog[]): MonthlySummary[] {
  const grouped = new Map<string, DailyLog[]>();

  for (const log of logs) {
    const ym = log.date.slice(0, 7);
    const list = grouped.get(ym) ?? [];
    list.push(log);
    grouped.set(ym, list);
  }

  const summaries: MonthlySummary[] = [];

  for (const [yearMonth, monthLogs] of grouped.entries()) {
    const chronological = [...monthLogs].sort((a, b) => a.date.localeCompare(b.date));
    const sentDays = chronological.filter((l) => l.syncStatus === 'sent').length;

    const validWindows = chronological
      .map((l) => calculateEatingWindow(l.firstMealTime, l.lastMealTime))
      .filter((w): w is EatingWindowResult => w !== null && !w.isInvalid);

    const avgWindowMinutes =
      validWindows.length > 0
        ? Math.round(validWindows.reduce((acc, w) => acc + w.minutes, 0) / validWindows.length)
        : null;

    const weightedLogs = chronological.filter(
      (l) => typeof l.weightKg === 'number' && !Number.isNaN(l.weightKg)
    );
    const firstWeightKg = weightedLogs.length > 0 ? weightedLogs[0].weightKg! : null;
    const lastWeightKg =
      weightedLogs.length > 0 ? weightedLogs[weightedLogs.length - 1].weightKg! : null;
    const weightDeltaKg =
      weightedLogs.length >= 2 && firstWeightKg !== null && lastWeightKg !== null
        ? Number((lastWeightKg - firstWeightKg).toFixed(2))
        : null;

    summaries.push({
      yearMonth,
      label: formatMonthLabel(yearMonth),
      totalDays: chronological.length,
      sentDays,
      avgWindowMinutes,
      firstWeightKg,
      lastWeightKg,
      weightDeltaKg,
      weightCount: weightedLogs.length,
    });
  }

  return summaries.sort((a, b) => b.yearMonth.localeCompare(a.yearMonth));
}

export function formatSignedKg(delta: number): string {
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toFixed(1)} kg`;
}

export function calculateAverageSleepMinutes(logs: DailyLog[]): number | null {
  const values: number[] = [];
  for (const log of logs) {
    const mins = timeToMinutes(log.sleepTime);
    if (mins === null) continue;
    // Normalize midnight-crossing hours (00:00–05:59) as 24:00–29:59 for accurate averaging
    values.push(isMidnightCrossingSleep(log.sleepTime) ? mins + 24 * 60 : mins);
  }
  if (values.length === 0) return null;
  const avg = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  return avg % (24 * 60);
}

export function minutesToHHmm(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${pad2(h)}:${pad2(m)}`;
}

/**
 * Formatea un timestamp ISO de envío con fecha completa (día, mes, año) y hora local:
 * ej. "26 dic 2026 · 13:58"
 */
export function formatSentAt(iso?: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';

  const datePart = new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
    .format(dt)
    .replace(/\./g, '');

  const timePart = new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);

  return `${datePart} · ${timePart}`;
}
