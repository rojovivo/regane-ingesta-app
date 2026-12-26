<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  Link2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-vue-next';
import { useReganeStore } from '@/composables/useReganeStore';
import { DEFAULT_GOOGLE_FORM_CONFIG, cloneGoogleFormConfig } from '@/db';
import type { DailyLog } from '@/types/regane';
import {
  deriveFormResponseUrl,
  isValidGoogleFormUrl,
  normalizeGoogleFormViewUrl,
} from '@/services/googleForms';
import { parseKeepNotes } from '@/services/keepParser';
import { getTodayDateString, shiftDateString } from '@/services/timeUtils';

const {
  logs,
  errorLogs,
  formConfig,
  updateFormConfig,
  importLogs,
  loadDemoLogs,
  wipeErrorLogs,
  resetAllData,
} = useReganeStore();

const formUrlInput = ref(formConfig.value.viewFormUrl);
const configSavedMsg = ref('');
const configErrorMsg = ref('');

// Keep importer state
const keepRawText = ref('');
const keepPreview = ref<DailyLog[]>([]);
const keepImportMsg = ref('');

// Backup / diagnostics state
const backupMsg = ref('');
const confirmResetAll = ref(false);
const showDiagnostics = ref(false);
const errorLogFeedback = ref('');
const expandedErrorId = ref<number | null>(null);

watch(
  () => formConfig.value.viewFormUrl,
  (val) => {
    formUrlInput.value = val;
  }
);

const hasValidFormUrl = computed(() => isValidGoogleFormUrl(formUrlInput.value));

async function saveFormUrl() {
  configErrorMsg.value = '';
  const cleanedUrl = normalizeGoogleFormViewUrl(formUrlInput.value);

  if (!cleanedUrl) {
    const emptyCfg = cloneGoogleFormConfig(DEFAULT_GOOGLE_FORM_CONFIG);
    await updateFormConfig(emptyCfg);
    formUrlInput.value = '';
    configSavedMsg.value = 'Enlace borrado.';
    setTimeout(() => {
      configSavedMsg.value = '';
    }, 3000);
    return;
  }

  if (!isValidGoogleFormUrl(cleanedUrl)) {
    configErrorMsg.value =
      'Introduce un enlace válido de Google Forms (debe empezar por https://docs.google.com/forms/... o https://forms.gle/...).';
    return;
  }

  const base = cloneGoogleFormConfig(formConfig.value);
  base.viewFormUrl = cleanedUrl;
  base.formResponseUrl = deriveFormResponseUrl(cleanedUrl);
  base.entryIds = { ...DEFAULT_GOOGLE_FORM_CONFIG.entryIds };

  await updateFormConfig(base);
  formUrlInput.value = cleanedUrl;
  configSavedMsg.value = 'Enlace del formulario guardado correctamente.';
  setTimeout(() => {
    configSavedMsg.value = '';
  }, 3000);
}

function analyzeKeepText() {
  keepImportMsg.value = '';
  keepPreview.value = parseKeepNotes(keepRawText.value);
  if (keepPreview.value.length === 0) {
    keepImportMsg.value =
      'No se detectaron fechas válidas. Usa formatos como "15/10/2026" o "2026-10-15".';
  }
}

async function confirmKeepImport() {
  if (keepPreview.value.length === 0) return;
  const count = await importLogs(keepPreview.value);
  keepImportMsg.value = `Se importaron ${count} registro(s) correctamente.`;
  keepPreview.value = [];
  keepRawText.value = '';
}

function exportJsonBackup() {
  const blob = new Blob([JSON.stringify(logs.value, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `regane-copia-${getTodayDateString()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  backupMsg.value = `Copia descargada con ${logs.value.length} día(s).`;
}

function exportCsvBackup() {
  const header = [
    'date',
    'wakeUpTime',
    'firstMealTime',
    'lastMealTime',
    'sleepTime',
    'weightKg',
    'weightTimestamp',
    'notes',
    'syncStatus',
    'sentAt',
  ];
  const rows = logs.value.map((l) =>
    [
      l.date,
      l.wakeUpTime ?? '',
      l.firstMealTime ?? '',
      l.lastMealTime ?? '',
      l.sleepTime ?? '',
      l.weightKg ?? '',
      l.weightTimestamp ?? '',
      `"${(l.notes ?? '').replace(/"/g, '""')}"`,
      l.syncStatus,
      l.sentAt ?? '',
    ].join(',')
  );
  const csv = [header.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `regane-registros-${getTodayDateString()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  backupMsg.value = `Tabla CSV descargada con ${logs.value.length} día(s).`;
}

async function handleJsonImport(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text) as DailyLog[];
    if (!Array.isArray(parsed)) throw new Error('Formato inválido');
    const valid = parsed.filter((item) => item && typeof item.date === 'string');
    const count = await importLogs(valid);
    backupMsg.value = `Restaurados ${count} registro(s) correctamente.`;
  } catch {
    backupMsg.value = 'No se pudo leer el archivo de copia de seguridad.';
  } finally {
    input.value = '';
  }
}

async function loadDemoData() {
  const today = getTodayDateString();
  const now = new Date().toISOString();
  const sample: DailyLog[] = [];

  for (let i = 13; i >= 1; i--) {
    const date = shiftDateString(today, -i);
    const wakeMin = 15 + (i % 4) * 10;
    const firstMin = 30 + (i % 3) * 15;
    const lastHour = i % 5 === 0 ? 20 : 19;
    const lastMin = 15 + (i % 4) * 10;
    const sleepTime = i % 3 === 0 ? '00:15' : i % 2 === 0 ? '23:40' : '23:25';
    const weight = Number((99.8 - (13 - i) * 0.18 + (i % 2 === 0 ? 0.1 : -0.05)).toFixed(2));

    sample.push({
      date,
      wakeUpTime: `07:${String(wakeMin).padStart(2, '0')}`,
      firstMealTime: `09:${String(firstMin).padStart(2, '0')}`,
      lastMealTime: `${lastHour}:${String(lastMin).padStart(2, '0')}`,
      sleepTime,
      weightKg: i % 2 === 0 || i === 13 || i === 1 ? weight : undefined,
      weightTimestamp: i % 2 === 0 || i === 13 || i === 1 ? '07:42:10' : undefined,
      notes: i === 7 ? 'Día de revisión 2' : i === 3 ? 'Cena familiar' : undefined,
      syncStatus: i > 2 ? 'sent' : 'ready',
      sentAt: i > 2 ? now : undefined,
      createdAt: now,
      updatedAt: now,
    });
  }

  const count = await loadDemoLogs(sample);
  backupMsg.value =
    count > 0
      ? `Cargados ${count} días de ejemplo para explorar Historial y Estadísticas.`
      : 'Ya tienes registros guardados: no se han añadido datos de prueba para no mezclarlos.';
}

async function handleResetAllData() {
  await resetAllData();
  keepPreview.value = [];
  keepRawText.value = '';
  expandedErrorId.value = null;
  confirmResetAll.value = false;
  backupMsg.value = 'Base de datos vaciada por completo. Todos los registros han sido eliminados.';
}

function formatErrorTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

async function copyErrorReport() {
  if (errorLogs.value.length === 0) return;
  const payload = JSON.stringify(errorLogs.value, null, 2);
  try {
    await navigator.clipboard.writeText(payload);
    errorLogFeedback.value = 'Reporte copiado al portapapeles.';
  } catch {
    errorLogFeedback.value = 'No se pudo copiar automáticamente; usa Exportar JSON.';
  }
  setTimeout(() => {
    errorLogFeedback.value = '';
  }, 3000);
}

function exportErrorLogsJson() {
  const blob = new Blob([JSON.stringify(errorLogs.value, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `regane-error-logs-${getTodayDateString()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  errorLogFeedback.value = `Exportados ${errorLogs.value.length} evento(s).`;
}

async function handleClearErrorLogs() {
  await wipeErrorLogs();
  expandedErrorId.value = null;
  errorLogFeedback.value = 'Registro de errores limpiado.';
  setTimeout(() => {
    errorLogFeedback.value = '';
  }, 3000);
}
</script>

<template>
  <div class="space-y-4">
    <!-- Simplified Google Form URL Card -->
    <section class="health-card p-4 space-y-3.5">
      <div class="flex items-center gap-2.5">
        <div class="w-9 h-9 rounded-xl bg-teal-soft text-teal-primary flex items-center justify-center shrink-0">
          <Link2 class="w-4 h-4" />
        </div>
        <div>
          <h2 class="text-sm font-bold text-slate-ink">Formulario del Estudio REGANE</h2>
          <p class="text-[11px] text-slate-muted">
            Pega aquí el enlace que te ha facilitado el equipo investigador
          </p>
        </div>
      </div>

      <div class="space-y-2.5">
        <div>
          <label for="regane-form-url" class="block text-xs font-semibold text-slate-ink mb-1">
            Enlace de tu formulario
          </label>
          <input
            id="regane-form-url"
            v-model="formUrlInput"
            type="url"
            class="field-input text-xs"
            placeholder="https://docs.google.com/forms/d/e/.../viewform"
          />
        </div>

        <div
          v-if="hasValidFormUrl"
          class="rounded-xl bg-emerald-soft border border-emerald-success/20 px-3 py-2 flex items-center gap-2 text-xs text-emerald-success font-medium"
        >
          <CheckCircle2 class="w-4 h-4 shrink-0" />
          <span>
            Enlace de Google Forms válido · Tus horas y observaciones se rellenarán
            automáticamente.
          </span>
        </div>

        <p
          v-if="configErrorMsg"
          class="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2"
        >
          {{ configErrorMsg }}
        </p>

        <button type="button" class="w-full btn-primary" @click="saveFormUrl">
          <Check class="w-4 h-4" />
          <span>Guardar enlace</span>
        </button>

        <p
          v-if="configSavedMsg"
          class="text-xs font-semibold text-emerald-success bg-emerald-soft rounded-xl px-3 py-2"
        >
          {{ configSavedMsg }}
        </p>
      </div>
    </section>

    <!-- Google Keep Importer Card -->
    <section class="health-card p-4 space-y-3">
      <div class="flex items-center gap-2.5">
        <div class="w-9 h-9 rounded-xl bg-emerald-soft text-emerald-success flex items-center justify-center shrink-0">
          <Upload class="w-4 h-4" />
        </div>
        <div>
          <h2 class="text-sm font-bold text-slate-ink">Importar notas de Google Keep</h2>
          <p class="text-[11px] text-slate-muted">
            Pega tus registros antiguos para traer tu historial a la app
          </p>
        </div>
      </div>

      <textarea
        v-model="keepRawText"
        rows="4"
        class="field-input text-xs"
        placeholder="Ejemplo:
15/10/2026 ✔️ Despertar 07:30, 1ª ingesta 09:15, Última 19:45, Dormir 00:10, 99.4 kg (día de revisión 2)
16/10/2026 07:40 09:30 20:00 23:45 99.1 kg"
      />

      <div class="flex gap-2">
        <button
          type="button"
          class="btn-secondary flex-1 py-2.5 text-xs"
          :disabled="!keepRawText.trim()"
          @click="analyzeKeepText"
        >
          Analizar texto
        </button>
        <button
          v-if="keepPreview.length > 0"
          type="button"
          class="btn-success flex-1 py-2.5 text-xs"
          @click="confirmKeepImport"
        >
          Importar {{ keepPreview.length }} día(s)
        </button>
      </div>

      <div
        v-if="keepPreview.length > 0"
        class="rounded-xl border border-gray-200 divide-y divide-gray-100 max-h-52 overflow-y-auto bg-soft-canvas/50"
      >
        <div
          v-for="item in keepPreview"
          :key="item.date"
          class="p-2.5 text-xs flex items-center justify-between gap-2"
        >
          <div>
            <p class="font-bold text-slate-ink">
              {{ item.date }}
              <span v-if="item.syncStatus === 'sent'" class="text-emerald-success ml-1">✔️</span>
            </p>
            <p class="text-[11px] text-slate-muted tabular-nums">
              {{ item.wakeUpTime || '--' }} · {{ item.firstMealTime || '--' }} ·
              {{ item.lastMealTime || '--' }} · {{ item.sleepTime || '--' }}
              <span v-if="item.weightKg"> · {{ item.weightKg }} kg</span>
            </p>
            <p v-if="item.notes" class="text-[11px] text-teal-dark truncate">{{ item.notes }}</p>
          </div>
        </div>
      </div>

      <p
        v-if="keepImportMsg"
        class="text-xs font-medium text-teal-dark bg-teal-soft/80 rounded-xl px-3 py-2"
      >
        {{ keepImportMsg }}
      </p>
    </section>

    <!-- Backup Card -->
    <section class="health-card p-4 space-y-3">
      <div class="flex items-center gap-2.5">
        <div class="w-9 h-9 rounded-xl bg-soft-canvas text-slate-ink flex items-center justify-center shrink-0">
          <Database class="w-4 h-4" />
        </div>
        <div>
          <h2 class="text-sm font-bold text-slate-ink">Copia de seguridad</h2>
          <p class="text-[11px] text-slate-muted">
            {{ logs.length }} día(s) guardados en tu dispositivo (funciona sin internet)
          </p>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2">
        <button type="button" class="btn-secondary py-2.5 text-xs" @click="exportJsonBackup">
          <Download class="w-3.5 h-3.5 text-teal-primary" />
          <span>Guardar copia</span>
        </button>

        <button type="button" class="btn-secondary py-2.5 text-xs" @click="exportCsvBackup">
          <FileSpreadsheet class="w-3.5 h-3.5 text-emerald-success" />
          <span>Exportar Excel/CSV</span>
        </button>

        <label class="btn-secondary py-2.5 text-xs cursor-pointer">
          <Upload class="w-3.5 h-3.5 text-teal-primary" />
          <span>Restaurar copia</span>
          <input type="file" accept="application/json" class="hidden" @change="handleJsonImport" />
        </label>

        <!-- Solo con la app vacía: nunca se mezclan con registros reales -->
        <button
          v-if="logs.length === 0"
          type="button"
          class="btn-secondary py-2.5 text-xs"
          @click="loadDemoData"
        >
          <Sparkles class="w-3.5 h-3.5 text-amber-500" />
          <span>Datos de prueba</span>
        </button>
      </div>

      <!-- Full Database Wipe with confirmation -->
      <div class="pt-2 border-t border-gray-100">
        <div
          v-if="confirmResetAll"
          class="rounded-xl border border-red-200 bg-red-50 p-3 space-y-2.5"
        >
          <p class="text-xs text-red-800">
            <strong>¿Borrar toda la base de datos?</strong> Se eliminarán todos los registros
            diarios, el enlace del formulario y el registro de errores del dispositivo.
          </p>
          <div class="flex gap-2">
            <button
              type="button"
              class="flex-1 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-slate-ink hover:bg-red-100/40 transition"
              @click="confirmResetAll = false"
            >
              Cancelar
            </button>
            <button
              type="button"
              class="flex-1 rounded-xl bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 transition"
              @click="handleResetAllData"
            >
              Sí, borrar todo
            </button>
          </div>
        </div>

        <button
          v-else
          type="button"
          class="w-full btn-secondary py-2.5 text-xs text-red-600 border-red-200 hover:bg-red-50"
          @click="confirmResetAll = true"
        >
          <Trash2 class="w-3.5 h-3.5" />
          <span>Borrar toda la base de datos</span>
        </button>
      </div>

      <p
        v-if="backupMsg"
        class="text-xs font-medium text-emerald-success bg-emerald-soft rounded-xl px-3 py-2"
      >
        {{ backupMsg }}
      </p>
    </section>

    <!-- Compact Collapsible Diagnostics / Error Log Card -->
    <section class="health-card p-4 space-y-3">
      <button
        type="button"
        class="w-full flex items-center justify-between gap-2 text-left"
        @click="showDiagnostics = !showDiagnostics"
      >
        <div class="flex items-center gap-2.5">
          <div
            class="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
            :class="
              errorLogs.length > 0
                ? 'bg-red-50 text-red-600'
                : 'bg-soft-canvas text-slate-muted'
            "
          >
            <Bug class="w-4 h-4" />
          </div>
          <div>
            <h2 class="text-xs font-bold text-slate-ink">Soporte y registro de errores</h2>
            <p class="text-[11px] text-slate-muted">
              {{
                errorLogs.length > 0
                  ? `${errorLogs.length} incidencia(s) registrada(s)`
                  : 'Sin incidencias registradas'
              }}
            </p>
          </div>
        </div>

        <component
          :is="showDiagnostics ? ChevronUp : ChevronDown"
          class="w-4 h-4 text-slate-muted shrink-0"
        />
      </button>

      <div v-if="showDiagnostics" class="space-y-3 pt-2 border-t border-gray-100">
        <div v-if="errorLogs.length > 0" class="flex flex-wrap gap-2">
          <button type="button" class="btn-secondary py-2 px-3 text-xs" @click="copyErrorReport">
            <Copy class="w-3.5 h-3.5 text-teal-primary" />
            <span>Copiar reporte</span>
          </button>
          <button
            type="button"
            class="btn-secondary py-2 px-3 text-xs"
            @click="exportErrorLogsJson"
          >
            <Download class="w-3.5 h-3.5 text-teal-primary" />
            <span>Exportar JSON</span>
          </button>
          <button
            type="button"
            class="btn-secondary py-2 px-3 text-xs text-red-600 hover:bg-red-50"
            @click="handleClearErrorLogs"
          >
            <Trash2 class="w-3.5 h-3.5" />
            <span>Limpiar</span>
          </button>
        </div>

        <div
          v-if="errorLogs.length === 0"
          class="rounded-xl bg-soft-canvas/70 border border-gray-100 p-3 text-xs text-slate-muted"
        >
          Todo funciona correctamente. Si alguna vez ocurre un fallo, quedará guardado aquí para
          poder enviarlo a soporte.
        </div>

        <div
          v-else
          class="rounded-xl border border-gray-200 divide-y divide-gray-100 max-h-60 overflow-y-auto bg-soft-canvas/40"
        >
          <div v-for="entry in errorLogs" :key="entry.id" class="p-3 space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <span
                class="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase"
                :class="
                  entry.level === 'warn'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-red-100 text-red-700'
                "
              >
                {{ entry.source }}
              </span>
              <span class="text-[11px] text-slate-muted tabular-nums">
                {{ formatErrorTimestamp(entry.timestamp) }}
              </span>
            </div>

            <p class="text-xs font-semibold text-slate-ink break-words font-mono">
              {{ entry.message }}
            </p>

            <p v-if="entry.context" class="text-[11px] text-slate-muted break-words">
              {{ entry.context }}
            </p>

            <div v-if="entry.stack">
              <button
                type="button"
                class="text-[11px] font-semibold text-teal-primary hover:text-teal-dark"
                @click="expandedErrorId = expandedErrorId === entry.id ? null : (entry.id ?? null)"
              >
                {{ expandedErrorId === entry.id ? 'Ocultar traza' : 'Ver detalle técnico' }}
              </button>
              <pre
                v-if="expandedErrorId === entry.id"
                class="mt-1.5 p-2 rounded-lg bg-slate-ink text-gray-100 text-[10px] overflow-x-auto whitespace-pre-wrap break-all"
              >{{ entry.stack }}</pre>
            </div>
          </div>
        </div>

        <p
          v-if="errorLogFeedback"
          class="text-xs font-medium text-teal-dark bg-teal-soft/80 rounded-xl px-3 py-2"
        >
          {{ errorLogFeedback }}
        </p>
      </div>
    </section>
  </div>
</template>
