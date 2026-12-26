import type { DailyLog, SyncStatus } from '@/types/regane';
import { pad2 } from '@/services/timeUtils';

const HEADER = [
  'Fecha',
  'Despertar',
  'Primera ingesta',
  'Última ingesta',
  'Dormir',
  'Peso (kg)',
  'Hora del peso',
  'Observaciones',
  'Estado',
  'Enviado el',
  'Hora de envío',
];

const STATUS_LABELS: Record<SyncStatus, string> = {
  draft: 'Borrador',
  ready: 'Pendiente de enviar',
  sent: 'Enviado',
  modified: 'Pendiente de reenviar',
  error: 'Error de envío',
};

/** Texto entre comillas. Excel ejecutaría como fórmula una nota que empiece por = + - @ */
function textCell(value = ''): string {
  const safe = /^\s*[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** ISO → fecha y hora locales, en dos celdas: juntas no caben en la columna y Excel muestra ##### */
function localDateAndTime(iso?: string): [string, string] {
  const d = new Date(iso ?? '');
  if (Number.isNaN(d.getTime())) return ['', ''];
  return [
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
  ];
}

/**
 * Tabla para Excel en español: separa con ';' porque la coma es el decimal,
 * y empieza con BOM porque sin él Excel estropea tildes y eñes.
 */
export function buildCsv(logs: DailyLog[]): string {
  const rows = logs.map((l) => [
    l.date,
    l.wakeUpTime ?? '',
    l.firstMealTime ?? '',
    l.lastMealTime ?? '',
    l.sleepTime ?? '',
    l.weightKg === undefined ? '' : String(l.weightKg).replace('.', ','),
    l.weightTimestamp ?? '',
    textCell(l.notes),
    STATUS_LABELS[l.syncStatus],
    ...localDateAndTime(l.sentAt),
  ]);
  return '\uFEFF' + [HEADER, ...rows].map((cells) => cells.join(';') + '\r\n').join('');
}
