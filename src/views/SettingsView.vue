<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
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
  Trash2,
  Upload,
} from '@lucide/vue';
import AboutCard from '@/components/AboutCard.vue';
import { useReganeStore } from '@/composables/useReganeStore';
import {
  DEFAULT_GOOGLE_FORM_CONFIG,
  cloneGoogleFormConfig,
  type RestoreConflict,
} from '@/db';
import {
  deriveFormResponseUrl,
  isShortGoogleFormUrl,
  isValidGoogleFormUrl,
  normalizeGoogleFormViewUrl,
} from '@/services/googleForms';
import { describeRestoreConflict, parseBackup, type ParsedBackup } from '@/services/backup';
import { buildCsv } from '@/services/csv';
import { downloadFile } from '@/services/downloadFile';
import { formatDateHeading, formatSentAt, getTodayDateString } from '@/services/timeUtils';

const {
  logs,
  errorLogs,
  formConfig,
  backupState,
  isStoragePersisted,
  downloadBackup,
  updateFormConfig,
  restoreLogs,
  wipeErrorLogs,
  resetAllData,
} = useReganeStore();

const formUrlInput = ref(formConfig.value.viewFormUrl);
const configSavedMsg = ref('');
const rejectedFormUrl = ref('');

// Backup / diagnostics state
const backupMsg = ref('');
const backupIssues = ref<string[]>([]);
// Copia a la espera de que el usuario acepte sustituir datos más recientes
const pendingRestore = ref<{ backup: ParsedBackup; conflicts: RestoreConflict[] } | null>(null);
const restoreWarning = ref<HTMLElement | null>(null);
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
// Al intentar guardarlo, o si se guardó cuando la app aún lo aceptaba; no mientras se escribe
const showFormUrlError = computed(
  () =>
    Boolean(formUrlInput.value.trim()) &&
    !hasValidFormUrl.value &&
    [rejectedFormUrl.value, formConfig.value.viewFormUrl].includes(formUrlInput.value)
);

async function saveFormUrl() {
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
    configSavedMsg.value = '';
    rejectedFormUrl.value = formUrlInput.value;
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

async function exportJsonBackup() {
  backupIssues.value = [];
  const count = await downloadBackup();
  backupMsg.value = `Copia descargada con ${count} día(s).`;
}

function exportCsvBackup() {
  downloadFile(
    buildCsv(logs.value),
    'text/csv;charset=utf-8;',
    `regane-registros-${getTodayDateString()}.csv`
  );
  backupIssues.value = [];
  backupMsg.value = `Tabla CSV descargada con ${logs.value.length} día(s).`;
}

async function restoreBackup(backup: ParsedBackup, accepted?: RestoreConflict[]) {
  const { count, conflicts } = await restoreLogs(backup.logs, accepted);
  if (conflicts.length > 0) {
    backupMsg.value = '';
    pendingRestore.value = { backup, conflicts };
    // En el móvil, la barra inferior taparía los botones
    await nextTick();
    restoreWarning.value?.scrollIntoView({ block: 'center' });
    return;
  }
  backupIssues.value = backup.issues;
  backupMsg.value =
    count > 0
      ? `Restaurados ${count} registro(s) correctamente.`
      : 'El archivo no contiene ningún registro válido. No se ha cambiado nada.';
}

async function confirmRestore() {
  const pending = pendingRestore.value;
  if (!pending) return;
  pendingRestore.value = null;
  try {
    await restoreBackup(pending.backup, pending.conflicts);
  } catch {
    backupMsg.value = 'No se pudo restaurar la copia. No se ha cambiado nada.';
  }
}

function cancelRestore() {
  pendingRestore.value = null;
  backupMsg.value = 'Restauración cancelada. No se ha cambiado nada.';
}

async function handleJsonImport(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  backupIssues.value = [];
  pendingRestore.value = null;
  try {
    await restoreBackup(parseBackup(await file.text()));
  } catch {
    backupMsg.value = 'No se pudo leer el archivo de copia de seguridad. No se ha cambiado nada.';
  } finally {
    input.value = '';
  }
}

async function handleResetAllData() {
  await resetAllData();
  expandedErrorId.value = null;
  confirmResetAll.value = false;
  pendingRestore.value = null;
  backupIssues.value = [];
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
  downloadFile(
    JSON.stringify(errorLogs.value, null, 2),
    'application/json',
    `regane-error-logs-${getTodayDateString()}.json`
  );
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
          class="rounded-xl bg-emerald-soft border border-emerald-success/20 px-3 py-2 flex items-center gap-2 text-xs text-emerald-dark font-medium"
        >
          <CheckCircle2 class="w-4 h-4 shrink-0" />
          <span>
            Enlace de Google Forms válido · Tus horas y observaciones se rellenarán
            automáticamente.
          </span>
        </div>

        <p
          v-if="showFormUrlError"
          class="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2"
          role="alert"
        >
          <template v-if="isShortGoogleFormUrl(formUrlInput)">
            Con este enlace corto, el formulario se abriría vacío. Ábrelo en el navegador, copia la
            dirección larga que aparece arriba y pégala aquí: empieza por
            <strong>docs.google.com/forms</strong>.
          </template>
          <template v-else>
            Este enlace no sirve para responder el formulario. Pega el que te envió el equipo del
            estudio: empieza por <strong>docs.google.com/forms</strong> y contiene la palabra
            <strong>viewform</strong>.
          </template>
        </p>

        <button type="button" class="w-full btn-primary" @click="saveFormUrl">
          <Check class="w-4 h-4" />
          <span>Guardar enlace</span>
        </button>

        <p
          v-if="configSavedMsg"
          class="text-xs font-semibold text-emerald-dark bg-emerald-soft rounded-xl px-3 py-2"
        >
          {{ configSavedMsg }}
        </p>
      </div>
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
          <p class="text-[11px] text-slate-muted">
            Última copia: {{ formatSentAt(backupState.lastBackupAt) || 'nunca' }}
          </p>
        </div>
      </div>

      <p
        v-if="logs.length > 0"
        class="text-[11px] rounded-xl px-3 py-2"
        :class="
          isStoragePersisted ? 'bg-emerald-soft text-slate-ink' : 'bg-amber-50 text-amber-900'
        "
      >
        {{
          isStoragePersisted
            ? 'El navegador no borrará tus datos aunque falte espacio. Si desinstalas la app o cambias de móvil, sí se pierden: guarda copias.'
            : 'El navegador podría borrar tus datos si falta espacio. Instala la app en el móvil y guarda copias.'
        }}
      </p>

      <div class="grid grid-cols-2 gap-2">
        <button type="button" class="btn-secondary py-2.5 text-xs" @click="exportJsonBackup">
          <Download class="w-3.5 h-3.5 text-teal-primary" />
          <span>Guardar copia</span>
        </button>

        <label class="btn-secondary py-2.5 text-xs cursor-pointer">
          <Upload class="w-3.5 h-3.5 text-teal-primary" />
          <span>Restaurar copia</span>
          <input type="file" accept="application/json" class="hidden" @change="handleJsonImport" />
        </label>

        <button type="button" class="btn-secondary col-span-2 py-2.5 text-xs" @click="exportCsvBackup">
          <FileSpreadsheet class="w-3.5 h-3.5 text-emerald-success" />
          <span>Exportar Excel/CSV</span>
        </button>
      </div>

      <!-- Restore over newer data: ask first -->
      <div
        v-if="pendingRestore"
        ref="restoreWarning"
        class="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2.5 text-xs text-amber-900"
        role="alert"
      >
        <p>
          <strong>Esta copia cambiaría datos más recientes.</strong> Modificaste
          {{ pendingRestore.conflicts.length }} día(s) después de guardarla. Todavía no se ha
          cambiado nada.
        </p>
        <ul class="max-h-48 overflow-y-auto space-y-1.5">
          <li v-for="conflict in pendingRestore.conflicts" :key="conflict.date">
            <p class="font-bold">{{ formatDateHeading(conflict.date) }}</p>
            <ul class="list-disc pl-4">
              <li v-for="change in describeRestoreConflict(conflict)" :key="change">
                {{ change }}
              </li>
            </ul>
          </li>
        </ul>
        <div class="flex gap-2">
          <button
            type="button"
            class="flex-1 rounded-xl border border-amber-200 bg-white px-3 py-2 font-semibold text-slate-ink hover:bg-amber-100/40 transition"
            @click="cancelRestore"
          >
            Cancelar
          </button>
          <button
            type="button"
            class="flex-1 rounded-xl bg-red-600 px-3 py-2 font-semibold text-white hover:bg-red-700 transition"
            @click="confirmRestore"
          >
            Sí, restaurar
          </button>
        </div>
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
        class="text-xs font-medium text-emerald-dark bg-emerald-soft rounded-xl px-3 py-2"
      >
        {{ backupMsg }}
      </p>
      <div
        v-if="backupIssues.length > 0"
        class="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2"
        role="alert"
      >
        <p class="font-bold">Datos no válidos que no se han restaurado:</p>
        <ul class="mt-1 list-disc pl-4 max-h-32 overflow-y-auto">
          <li v-for="(issue, index) in backupIssues" :key="index">{{ issue }}</li>
        </ul>
      </div>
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
                class="text-[11px] font-semibold text-teal-deep hover:underline"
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
          class="text-xs font-medium text-teal-deep bg-teal-soft/80 rounded-xl px-3 py-2"
        >
          {{ errorLogFeedback }}
        </p>
      </div>
    </section>

    <AboutCard />

    <p class="px-4 text-center text-xs text-slate-muted">
      App independiente, no oficial, creada para ayudar a participantes del Estudio REGANE.
    </p>
  </div>
</template>
