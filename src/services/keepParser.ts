import type { DailyLog } from '@/types/regane';
import { pad2 } from '@/services/timeUtils';
import { hasCoreMilestones } from '@/db';

const SPANISH_MONTHS: Record<string, number> = {
  ene: 1,
  enero: 1,
  feb: 2,
  febrero: 2,
  mar: 3,
  marzo: 3,
  abr: 4,
  abril: 4,
  may: 5,
  mayo: 5,
  jun: 6,
  junio: 6,
  jul: 7,
  julio: 7,
  ago: 8,
  agosto: 8,
  sep: 9,
  sept: 9,
  septiembre: 9,
  oct: 10,
  octubre: 10,
  nov: 11,
  noviembre: 11,
  dic: 12,
  diciembre: 12,
};

function parseDateFromLine(line: string, fallbackYear: number): string | null {
  // YYYY-MM-DD
  const isoMatch = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/.exec(line);
  if (isoMatch) {
    return `${isoMatch[1]}-${pad2(Number(isoMatch[2]))}-${pad2(Number(isoMatch[3]))}`;
  }

  // DD/MM/YYYY or DD/MM/YY or DD-MM-YYYY
  const dmyMatch = /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/.exec(line);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      let year = fallbackYear;
      if (dmyMatch[3]) {
        year = dmyMatch[3].length === 2 ? 2000 + Number(dmyMatch[3]) : Number(dmyMatch[3]);
      }
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  // "15 oct" or "15 de octubre 2025"
  const textMatch = /\b(\d{1,2})\s+(?:de\s+)?([a-záéíóú]+)(?:\s+(?:de\s+)?(20\d{2}))?\b/i.exec(line);
  if (textMatch) {
    const day = Number(textMatch[1]);
    const monthKey = textMatch[2].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const month = SPANISH_MONTHS[monthKey];
    if (month && day >= 1 && day <= 31) {
      const year = textMatch[3] ? Number(textMatch[3]) : fallbackYear;
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  return null;
}

function normalizeTimeToken(raw: string): string {
  const [h, m] = raw.replace('.', ':').split(':').map(Number);
  return `${pad2(h)}:${pad2(m)}`;
}

/**
 * Analiza texto pegado desde Google Keep y genera objetos DailyLog listos para importar.
 * Soporta registros de una línea o bloques multilínea encabezados por fecha.
 */
export function parseKeepNotes(rawText: string, defaultYear = new Date().getFullYear()): DailyLog[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return [];

  // Agrupar líneas por fecha detectada
  const blocks: Array<{ date: string; content: string }> = [];
  let currentBlock: { date: string; lines: string[] } | null = null;

  for (const line of lines) {
    const detectedDate = parseDateFromLine(line, defaultYear);
    if (detectedDate) {
      if (currentBlock) {
        blocks.push({ date: currentBlock.date, content: currentBlock.lines.join(' | ') });
      }
      currentBlock = { date: detectedDate, lines: [line] };
    } else if (currentBlock) {
      currentBlock.lines.push(line);
    }
  }

  if (currentBlock) {
    blocks.push({ date: currentBlock.date, content: currentBlock.lines.join(' | ') });
  }

  const now = new Date().toISOString();
  const parsedMap = new Map<string, DailyLog>();

  for (const block of blocks) {
    const text = block.content;
    const isSent = /[✔️✅✔]/.test(text);

    // Extraer horas etiquetadas si existen
    const wakeMatch = /(?:despertar|desp|levantar|wake)[^0-9]{0,12}(\d{1,2}[:.]\d{2})/i.exec(text);
    const firstMatch =
      /(?:1[ªa]?\s*ingesta|primera(?:\s+ingesta)?|desayuno|inicio)[^0-9]{0,12}(\d{1,2}[:.]\d{2})/i.exec(
        text
      );
    const lastMatch =
      /(?:[uú]ltima(?:\s+ingesta)?|cena|fin)[^0-9]{0,12}(\d{1,2}[:.]\d{2})/i.exec(text);
    const sleepMatch = /(?:dormir|acostar|sue[ñn]o|sleep)[^0-9]{0,12}(\d{1,2}[:.]\d{2})/i.exec(text);

    let wakeUpTime = wakeMatch ? normalizeTimeToken(wakeMatch[1]) : undefined;
    let firstMealTime = firstMatch ? normalizeTimeToken(firstMatch[1]) : undefined;
    let lastMealTime = lastMatch ? normalizeTimeToken(lastMatch[1]) : undefined;
    let sleepTime = sleepMatch ? normalizeTimeToken(sleepMatch[1]) : undefined;

    // Extraer timestamp del peso (HH:mm:ss) antes de buscar tiempos HH:mm posicionales
    const weightTsMatch = /\b(\d{1,2}:\d{2}:\d{2})\b/.exec(text);
    const weightTimestamp = weightTsMatch ? weightTsMatch[1] : undefined;

    // Si no había etiquetas explícitas, asignar los HH:mm encontrados por orden posicional
    if (!wakeUpTime && !firstMealTime && !lastMealTime && !sleepTime) {
      const textWithoutTs = weightTimestamp ? text.replace(weightTimestamp, '') : text;
      const allTimes = [...textWithoutTs.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)].map(
        (m) => `${pad2(Number(m[1]))}:${m[2]}`
      );
      if (allTimes[0]) wakeUpTime = allTimes[0];
      if (allTimes[1]) firstMealTime = allTimes[1];
      if (allTimes[2]) lastMealTime = allTimes[2];
      if (allTimes[3]) sleepTime = allTimes[3];
    }

    // Extraer peso (ej. "98.4 kg", "98,4kg", "peso: 98.4")
    let weightKg: number | undefined;
    const weightMatch =
      /(?:peso[:\s]*)?(\d{2,3}[.,]\d{1,2})\s*(?:kg)?\b/i.exec(text) ??
      /\bpeso[:\s]*(\d{2,3})\b/i.exec(text);
    if (weightMatch) {
      const val = Number(weightMatch[1].replace(',', '.'));
      if (val >= 30 && val <= 250) {
        weightKg = Number(val.toFixed(2));
      }
    }

    // Extraer notas (ej. texto tras "Nota:" o paréntesis o comentarios restantes)
    let notes: string | undefined;
    const explicitNoteMatch = /(?:notas?|incidencia|obs)[:\s-]+([^|]+)/i.exec(text);
    if (explicitNoteMatch) {
      notes = explicitNoteMatch[1].replace(/[✔️✅✔]/g, '').trim();
    } else {
      const parenMatch = /\(([^)]+)\)/.exec(text);
      if (parenMatch) {
        notes = parenMatch[1].trim();
      }
    }

    const baseLog: DailyLog = {
      date: block.date,
      wakeUpTime,
      firstMealTime,
      lastMealTime,
      sleepTime,
      weightKg,
      weightTimestamp,
      notes: notes || undefined,
      syncStatus: isSent
        ? 'sent'
        : hasCoreMilestones({ wakeUpTime, firstMealTime, lastMealTime, sleepTime })
          ? 'ready'
          : 'draft',
      sentAt: undefined,
      createdAt: now,
      updatedAt: now,
    };

    parsedMap.set(block.date, baseLog);
  }

  return [...parsedMap.values()].sort((a, b) => b.date.localeCompare(a.date));
}
