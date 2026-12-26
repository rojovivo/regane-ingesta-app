import type { DailyLog, GoogleFormConfig } from '@/types/regane';
import { DEFAULT_GOOGLE_FORM_CONFIG } from '@/db';
import { calculateEatingWindow } from '@/services/timeUtils';

export interface GoogleFormSubmitResult {
  ok: boolean;
  prefilledUrl: string;
  error?: string;
}

/** Página para responder: /forms/d/e/ID/viewform, también con cuenta (/u/0) o dominio (/a/dominio). */
const ANSWER_FORM_PATH = /^(\/a\/[^/]+)?\/forms(\/u\/\d+)?\/d\/(e\/)?[\w-]+\/viewform$/;

export function isValidGoogleFormUrl(rawUrl: string): boolean {
  try {
    const { protocol, hostname, pathname } = new URL(normalizeGoogleFormViewUrl(rawUrl));
    if (protocol !== 'https:' && protocol !== 'http:') return false;
    return hostname === 'docs.google.com' && ANSWER_FORM_PATH.test(pathname);
  } catch {
    return false;
  }
}

/** Los enlaces cortos abren el formulario vacío: al redirigir, Google descarta los datos rellenados. */
export function isShortGoogleFormUrl(rawUrl: string): boolean {
  try {
    return new URL(rawUrl.trim()).hostname === 'forms.gle';
  } catch {
    return false;
  }
}

export function normalizeGoogleFormViewUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    // Google da error con «/viewform/» o en mayúsculas; «closedform» es el mismo formulario cerrado
    url.pathname = url.pathname.replace(/\/(viewform|formResponse|closedform)\/?$/i, '/viewform');
    url.searchParams.delete('usp');
    // Con edit2 se modificaría una respuesta ya enviada en vez de crear una nueva
    url.searchParams.delete('edit2');
    return url.toString();
  } catch {
    return trimmed;
  }
}

export function getEffectiveEntryIds(config: GoogleFormConfig): GoogleFormConfig['entryIds'] {
  const hasCustom = Object.values(config.entryIds).some((v) => Boolean(v && v.trim()));
  return hasCustom ? config.entryIds : DEFAULT_GOOGLE_FORM_CONFIG.entryIds;
}

export function normalizeEntryId(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^entry\.\d+$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^\d+$/.test(trimmed)) {
    return `entry.${trimmed}`;
  }
  return trimmed;
}

export function deriveFormResponseUrl(viewFormUrl: string): string {
  const trimmed = viewFormUrl.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    url.pathname = url.pathname.replace(/\/viewform\/?$/i, '/formResponse');
    url.search = '';
    return url.toString();
  } catch {
    return trimmed.replace(/\/viewform(\?.*)?$/i, '/formResponse');
  }
}

export function hasConfiguredEntryIds(config: GoogleFormConfig): boolean {
  const ids = Object.values(config.entryIds);
  return ids.some((v) => Boolean(v && v.trim()));
}

/**
 * El estudio solo da por hecho que pasa al día siguiente la hora de dormir.
 * Una última ingesta de madrugada hay que aclararla en las observaciones (acordado con REGANE).
 */
export function getNextDayMealNote(log: DailyLog): string | null {
  return calculateEatingWindow(log.firstMealTime, log.lastMealTime)?.crossesMidnight
    ? `Última ingesta a las ${log.lastMealTime} del día siguiente`
    : null;
}

function buildSubmittedNotes(log: DailyLog): string | undefined {
  const notes = log.notes?.trim();
  const mealNote = getNextDayMealNote(log);
  if (!mealNote || notes?.toLowerCase().includes(mealNote.toLowerCase())) return notes;
  return notes ? `${mealNote}. ${notes}` : mealNote;
}

export function buildFormParams(log: DailyLog, config: GoogleFormConfig): URLSearchParams {
  const params = new URLSearchParams();
  const entryIds = getEffectiveEntryIds(config);

  const appendIfMapped = (entryKey: string | undefined, value: string | number | undefined) => {
    const normalized = normalizeEntryId(entryKey);
    if (!normalized) return;
    if (value === undefined || value === null || value === '') return;
    params.append(normalized, String(value));
  };

  appendIfMapped(entryIds.date, log.date);
  appendIfMapped(entryIds.wakeUpTime, log.wakeUpTime);
  appendIfMapped(entryIds.firstMealTime, log.firstMealTime);
  appendIfMapped(entryIds.lastMealTime, log.lastMealTime);
  appendIfMapped(entryIds.sleepTime, log.sleepTime);
  appendIfMapped(
    entryIds.weightKg,
    typeof log.weightKg === 'number' && !Number.isNaN(log.weightKg)
      ? log.weightKg.toFixed(2)
      : undefined
  );
  appendIfMapped(entryIds.notes, buildSubmittedNotes(log));

  return params;
}

/**
 * Genera la URL pre-rellenada oficial de Google Forms:
 * viewFormUrl?usp=pp_url&entry.XXXX=valor&...
 * Google Forms rellena automáticamente campos de Fecha (YYYY-MM-DD), Hora (HH:mm) y Texto.
 */
export function buildPrefilledUrl(log: DailyLog, config: GoogleFormConfig): string {
  const baseRaw = normalizeGoogleFormViewUrl(config.viewFormUrl);
  if (!baseRaw) return '';

  const formParams = buildFormParams(log, config);

  try {
    const url = new URL(baseRaw);
    url.searchParams.set('usp', 'pp_url');
    formParams.forEach((value, key) => {
      url.searchParams.set(key, value);
    });
    return url.toString();
  } catch {
    const separator = baseRaw.includes('?') ? '&' : '?';
    const qs = formParams.toString();
    return `${baseRaw}${separator}usp=pp_url${qs ? `&${qs}` : ''}`;
  }
}

/**
 * Extrae automáticamente todos los parámetros entry.XXXX de una URL pre-rellenada de Google Forms.
 */
export function extractEntryIdsFromPrefilledUrl(rawUrl: string): Array<{ id: string; sampleValue: string }> {
  try {
    const url = new URL(rawUrl.trim());
    const found: Array<{ id: string; sampleValue: string }> = [];
    const seen = new Set<string>();
    url.searchParams.forEach((value, key) => {
      if (/^entry\.\d+$/i.test(key) && !seen.has(key)) {
        seen.add(key);
        found.push({ id: key, sampleValue: value });
      }
    });
    return found;
  } catch {
    return [];
  }
}

/**
 * Envío directo POST con mode: 'no-cors' al endpoint /formResponse.
 */
export async function submitLogToGoogleForms(
  log: DailyLog,
  config: GoogleFormConfig
): Promise<GoogleFormSubmitResult> {
  const prefilledUrl = buildPrefilledUrl(log, config);

  if (!config.formResponseUrl.trim()) {
    return {
      ok: false,
      prefilledUrl,
      error: 'Falta configurar la URL de respuesta (/formResponse) en Ajustes.',
    };
  }

  if (!hasConfiguredEntryIds(config)) {
    return {
      ok: false,
      prefilledUrl,
      error:
        'Aún no has configurado los códigos entry.XXXX del formulario en Ajustes. Puedes abrir el formulario o configurarlos primero.',
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      prefilledUrl,
      error: 'Sin conexión a internet. El registro se guarda en local para enviarlo más tarde.',
    };
  }

  const params = buildFormParams(log, config);

  try {
    await fetch(config.formResponseUrl.trim(), {
      method: 'POST',
      mode: 'no-cors',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      },
      body: params.toString(),
    });

    return {
      ok: true,
      prefilledUrl,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de red al enviar a Google Forms.';
    return {
      ok: false,
      prefilledUrl,
      error: `${msg} Puedes usar el respaldo de formulario pre-rellenado.`,
    };
  }
}
