import type { App } from 'vue';
import { addErrorLog } from '@/db';
import { APP_VERSION } from '@/services/appVersion';
import type { ErrorLogLevel } from '@/types/regane';

export interface LogErrorParams {
  source: string;
  error: unknown;
  context?: string;
  level?: ErrorLogLevel;
}

type ErrorLogListener = () => void;
const listeners = new Set<ErrorLogListener>();

export function subscribeErrorLogs(listener: ErrorLogListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function normalizeError(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) {
    return {
      message: error.message || error.name || 'Error desconocido',
      stack: error.stack,
    };
  }
  if (typeof error === 'string') {
    return { message: error };
  }
  try {
    return { message: JSON.stringify(error) };
  } catch {
    return { message: String(error) };
  }
}

export async function logAppError({
  source,
  error,
  context,
  level = 'error',
}: LogErrorParams): Promise<void> {
  const { message, stack } = normalizeError(error);
  const timestamp = new Date().toISOString();

  if (level === 'warn') {
    console.warn(`[REGANE][${source}]`, message, context ?? '');
  } else {
    console.error(`[REGANE][${source}]`, error, context ?? '');
  }

  try {
    await addErrorLog({
      timestamp,
      level,
      source,
      message,
      stack,
      context,
      appVersion: APP_VERSION,
    });
    listeners.forEach((fn) => fn());
  } catch (dbErr) {
    // Evitar bucles infinitos si IndexedDB no está disponible
    console.error('[REGANE][errorLogger] No se pudo persistir el error en IndexedDB:', dbErr);
  }
}

export function installGlobalErrorHandlers(
  app: App,
  getContext: () => string
): void {
  app.config.errorHandler = (err, instance, info) => {
    const componentName =
      (instance?.$options as { name?: string; __name?: string } | undefined)?.name ||
      (instance?.$options as { name?: string; __name?: string } | undefined)?.__name ||
      'unknown';
    void logAppError({
      source: 'vue:errorHandler',
      error: err,
      context: `${getContext()} | component=${componentName} | hook=${info}`,
    });
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('error', (event) => {
      const err = event.error ?? event.message ?? 'Error global de script';
      const loc = event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : '';
      void logAppError({
        source: 'window:error',
        error: err,
        context: [getContext(), loc].filter(Boolean).join(' | '),
      });
    });

    window.addEventListener('unhandledrejection', (event) => {
      void logAppError({
        source: 'window:unhandledrejection',
        error: event.reason ?? 'Promesa rechazada sin capturar',
        context: getContext(),
      });
    });
  }
}
