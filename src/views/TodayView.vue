<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Scale,
  Settings2,
  Sparkles,
  StickyNote,
  Timer,
  X,
} from '@lucide/vue';
import TimeActionCard from '@/components/TimeActionCard.vue';
import SyncBadge from '@/components/SyncBadge.vue';
import { useReganeStore } from '@/composables/useReganeStore';
import { createEmptyDailyLog } from '@/db';
import type { DailyLog, StampField } from '@/types/regane';
import {
  calculateAwakeMinutes,
  calculateEatingWindow,
  detectLastMealTypo,
  formatDateHeading,
  formatSentAt,
  getCurrentTimeHHmm,
  getCurrentTimeHHmmss,
  getTodayDateString,
  isMidnightCrossingSleep,
  minutesToDurationLabel,
  shiftDateString,
} from '@/services/timeUtils';
import { isValidWeight } from '@/services/backup';
import { buildPrefilledUrl, getNextDayMealNote, isValidGoogleFormUrl } from '@/services/googleForms';

const {
  logsByDate,
  formConfig,
  selectedDate,
  todayDate,
  pendingConfirmation,
  activeTab,
  isOnline,
  upsertLog,
  refreshLogs,
  markSent,
  selectDate,
  stampNow: stampFieldNow,
} = useReganeStore();

const weightInput = ref<string | number>('');
const weightError = ref<string>('');
const notesInput = ref<string>('');
// Solo se guarda lo que el usuario ha escrito, y en el día en que lo escribió
const weightDirty = ref(false);
const notesDirty = ref(false);
let draftsDate = selectedDate.value;
const datePickerRef = ref<HTMLInputElement | null>(null);

const showDuplicateConfirm = ref(false);
const feedbackBanner = ref<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
const lastSavedLabel = ref<string>('');

const currentLog = computed<DailyLog>(() => {
  return logsByDate.value.get(selectedDate.value) ?? createEmptyDailyLog(selectedDate.value);
});

const isToday = computed(() => selectedDate.value === todayDate.value);
const awaitingUserConfirmation = computed(
  () => pendingConfirmation.value?.date === selectedDate.value
);
const dateHeading = computed(() => formatDateHeading(selectedDate.value));

const eatingWindow = computed(() =>
  calculateEatingWindow(currentLog.value.firstMealTime, currentLog.value.lastMealTime)
);

const awakeDuration = computed(() => {
  const mins = calculateAwakeMinutes(currentLog.value.wakeUpTime, currentLog.value.sleepTime);
  return mins !== null ? minutesToDurationLabel(mins) : null;
});

const lastMealTypo = computed(() =>
  detectLastMealTypo(currentLog.value.lastMealTime, currentLog.value.firstMealTime)
);
const nextDayMealNote = computed(() => getNextDayMealNote(currentLog.value));
const sleepIsMidnight = computed(() => isMidnightCrossingSleep(currentLog.value.sleepTime));
const hasValidFormUrl = computed(() => isValidGoogleFormUrl(formConfig.value.viewFormUrl));
const prefilledUrl = computed(() =>
  hasValidFormUrl.value ? buildPrefilledUrl(currentLog.value, formConfig.value) : ''
);

const missingRequiredFields = computed(() => {
  const missing: string[] = [];
  if (!currentLog.value.wakeUpTime) missing.push('Despertar');
  if (!currentLog.value.firstMealTime) missing.push('Primera ingesta');
  if (!currentLog.value.lastMealTime) missing.push('Última ingesta');
  if (!currentLog.value.sleepTime) missing.push('Dormir');
  return missing;
});

function formatSpanishList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

const sendBlockReason = computed<{
  type: 'info' | 'warning';
  message: string;
} | null>(() => {
  if (!prefilledUrl.value) {
    return {
      type: 'warning',
      message: 'Configura el enlace del formulario REGANE en Ajustes para poder enviar.',
    };
  }
  if (!isOnline.value) {
    return {
      type: 'warning',
      message:
        'Sin conexión a internet. Tus datos están guardados y podrás enviarlos cuando vuelvas a estar conectado.',
    };
  }
  if (missingRequiredFields.value.length === 4) {
    return {
      type: 'info',
      message:
        'Anota los 4 horarios obligatorios (Despertar, Primera ingesta, Última ingesta y Dormir) para poder enviar.',
    };
  }
  if (missingRequiredFields.value.length > 0) {
    return {
      type: 'info',
      message: `Falta completar: ${formatSpanishList(missingRequiredFields.value)}.`,
    };
  }
  if (eatingWindow.value?.isInvalid) {
    return {
      type: 'warning',
      message: 'La última ingesta no puede ser anterior a la primera.',
    };
  }
  return null;
});

const canSendToForm = computed(() => sendBlockReason.value === null);

const quickNoteChips = ['Día de revisión', 'Viaje', 'Cena familiar', 'Ejercicio'];

watch(
  () => [selectedDate.value, currentLog.value.weightKg, currentLog.value.notes] as const,
  ([date, weight, notes]) => {
    if (date !== draftsDate) {
      // El día puede cambiar solo (medianoche, volver a la app) con texto a medio escribir
      void saveDrafts();
      draftsDate = date;
      weightDirty.value = false;
      notesDirty.value = false;
      showDuplicateConfirm.value = false;
      feedbackBanner.value = null;
      lastSavedLabel.value = '';
      weightError.value = '';
    }

    if (!weightDirty.value) {
      weightInput.value = typeof weight === 'number' && !Number.isNaN(weight) ? String(weight) : '';
      weightError.value = '';
    }
    if (!notesDirty.value) {
      notesInput.value = notes ?? '';
    }
  },
  { immediate: true }
);

// Cambiar de pestaña o salir de la app no siempre dispara blur en móviles
function saveDraftsWhenHidden() {
  if (document.visibilityState === 'hidden') void saveDrafts();
}
onMounted(() => document.addEventListener('visibilitychange', saveDraftsWhenHidden));
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', saveDraftsWhenHidden);
  void saveDrafts();
});

watch(
  () => currentLog.value.syncStatus,
  (status) => {
    if (status === 'modified' && feedbackBanner.value?.type === 'success') {
      feedbackBanner.value = null;
    }
  }
);

function showSavedStamp() {
  lastSavedLabel.value = `Guardado ${getCurrentTimeHHmm()}`;
}

async function updateTimeField(
  field: StampField,
  value: string | undefined
) {
  await upsertLog({
    date: selectedDate.value,
    [field]: value,
  });
  showSavedStamp();
}

async function stampNow(field: StampField) {
  const { saved } = await stampFieldNow(field);
  if (saved) showSavedStamp();
}

function parseWeight(raw: string): number | null {
  const parsed = Number(raw.replace(',', '.').trim());
  return isValidWeight(parsed) ? Number(parsed.toFixed(2)) : null;
}

/** Guarda lo escrito y pendiente. Un peso no válido se deja en el campo sin guardar. */
async function saveDrafts(): Promise<boolean> {
  const date = draftsDate;
  const stored = logsByDate.value.get(date);
  const changes: Partial<DailyLog> = {};

  if (weightDirty.value) {
    const draft = String(weightInput.value ?? '').trim();
    const weightKg = draft ? parseWeight(draft) : undefined;
    if (weightKg !== null) {
      weightDirty.value = false;
      weightInput.value = weightKg === undefined ? '' : String(weightKg);
      if (weightKg !== stored?.weightKg) {
        changes.weightKg = weightKg;
        changes.weightTimestamp = weightKg === undefined ? undefined : getCurrentTimeHHmmss();
      }
    }
  }

  if (notesDirty.value) {
    notesDirty.value = false;
    const notes = notesInput.value.trim();
    if (notes !== (stored?.notes ?? '')) changes.notes = notes || undefined;
  }

  if (Object.keys(changes).length === 0) return false;
  await upsertLog({ date, ...changes });
  return true;
}

async function applyLastMealTypoFix() {
  if (!lastMealTypo.value) return;
  await updateTimeField('lastMealTime', lastMealTypo.value.suggestedTime);
}

async function commitDrafts() {
  const draft = String(weightInput.value ?? '').trim();
  weightError.value =
    weightDirty.value && draft && parseWeight(draft) === null
      ? 'Introduce un peso válido en kg (ej. 98.4 o 98,4).'
      : '';
  if (await saveDrafts()) showSavedStamp();
}

async function clearWeight() {
  weightInput.value = '';
  weightDirty.value = true;
  await commitDrafts();
}

async function appendQuickNote(chip: string) {
  const existing = notesInput.value.trim();
  if (existing.toLowerCase().includes(chip.toLowerCase())) return;
  notesInput.value = existing ? `${existing}, ${chip.toLowerCase()}` : chip;
  notesDirty.value = true;
  await commitDrafts();
}

function goPrevDay() {
  selectDate(shiftDateString(selectedDate.value, -1));
}

function goNextDay() {
  selectDate(shiftDateString(selectedDate.value, 1));
}

function goToday() {
  selectDate(getTodayDateString());
}

function openDatePicker() {
  const el = datePickerRef.value;
  if (!el) return;
  if (typeof el.showPicker === 'function') {
    try {
      el.showPicker();
      return;
    } catch {
      // Fallback
    }
  }
  el.focus();
  el.click();
}

function onDatePickerChange(event: Event) {
  const val = (event.target as HTMLInputElement).value;
  if (val) {
    selectDate(val);
  }
}

async function openPrefilledForm({ allowResend = false } = {}) {
  if (!canSendToForm.value) return;
  const date = selectedDate.value;

  await commitDrafts();
  await refreshLogs();
  // Durante el guardado puede haber cambiado el día visible o el propio registro
  if (selectedDate.value !== date || !canSendToForm.value) return;

  if (['sent', 'modified'].includes(currentLog.value.syncStatus) && !allowResend) {
    showDuplicateConfirm.value = true;
    return;
  }

  showDuplicateConfirm.value = false;
  feedbackBanner.value = null;
  window.open(prefilledUrl.value, '_blank', 'noopener,noreferrer');
  pendingConfirmation.value = { ...currentLog.value };
}

async function confirmManualSent() {
  const submitted = pendingConfirmation.value;
  if (!submitted) return;
  await saveDrafts();
  const updated = await markSent(submitted);
  pendingConfirmation.value = null;

  if (!updated) {
    feedbackBanner.value = {
      type: 'error',
      message: 'Este día ya no está guardado en la app, así que no se ha marcado como enviado.',
    };
  } else if (updated.syncStatus === 'modified') {
    feedbackBanner.value = {
      type: 'info',
      message:
        'Has cambiado datos después de abrir el formulario. Vuelve a enviarlo para que el estudio tenga la última versión.',
    };
  } else {
    feedbackBanner.value = { type: 'success', message: '¡Genial! Día marcado como enviado.' };
  }
}

function discardPendingConfirmation() {
  pendingConfirmation.value = null;
}
</script>

<template>
  <div class="space-y-4">
    <!-- Top Date Switcher + Status Card -->
    <section class="health-card p-4">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            class="w-8 h-8 rounded-xl border border-gray-200 bg-soft-canvas/70 flex items-center justify-center text-slate-ink hover:bg-gray-100 active:scale-95 transition shrink-0"
            aria-label="Día anterior"
            @click="goPrevDay"
          >
            <ChevronLeft class="w-4 h-4" />
          </button>

          <button
            type="button"
            class="relative px-2 py-1 rounded-xl hover:bg-soft-canvas transition text-left min-w-0"
            @click="openDatePicker"
          >
            <div class="flex items-center gap-1.5">
              <Calendar class="w-3.5 h-3.5 text-teal-primary shrink-0" />
              <span class="text-sm font-bold text-slate-ink truncate">{{ dateHeading }}</span>
            </div>
            <input
              ref="datePickerRef"
              type="date"
              :value="selectedDate"
              class="sr-only"
              aria-label="Seleccionar fecha"
              @change="onDatePickerChange"
            />
          </button>

          <button
            type="button"
            class="w-8 h-8 rounded-xl border border-gray-200 bg-soft-canvas/70 flex items-center justify-center text-slate-ink hover:bg-gray-100 active:scale-95 transition shrink-0"
            aria-label="Día siguiente"
            @click="goNextDay"
          >
            <ChevronRight class="w-4 h-4" />
          </button>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <button
            v-if="!isToday"
            type="button"
            class="text-xs font-semibold text-teal-deep hover:bg-teal-primary/15 px-2 py-1 rounded-lg bg-teal-soft transition"
            @click="goToday"
          >
            Hoy
          </button>
          <SyncBadge :status="currentLog.syncStatus" />
        </div>
      </div>

      <!-- Eating Window & Awake KPI Bar -->
      <div class="mt-3.5 pt-3.5 border-t border-gray-100 grid grid-cols-2 gap-3">
        <div
          class="rounded-xl px-3 py-2.5 flex items-center gap-2.5"
          :class="
            eatingWindow?.isInvalid
              ? 'bg-amber-50 border border-amber-200'
              : eatingWindow
                ? 'bg-teal-soft/80 border border-teal-primary/15'
                : 'bg-soft-canvas/80 border border-gray-100'
          "
        >
          <div
            class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
            :class="
              eatingWindow?.isInvalid
                ? 'bg-amber-100 text-amber-700'
                : 'bg-white text-teal-primary shadow-sm'
            "
          >
            <Timer class="w-4 h-4" />
          </div>
          <div class="min-w-0">
            <p class="text-[11px] font-medium text-slate-muted leading-tight">Ventana ingesta</p>
            <p
              class="text-base font-bold tabular-nums leading-tight mt-0.5 truncate"
              :class="eatingWindow?.isInvalid ? 'text-amber-700' : 'text-slate-ink'"
            >
              {{ eatingWindow ? eatingWindow.formatted : '--h --m' }}
            </p>
          </div>
        </div>

        <div class="rounded-xl px-3 py-2.5 bg-soft-canvas/80 border border-gray-100 flex items-center gap-2.5">
          <div class="w-8 h-8 rounded-lg bg-white text-emerald-success shadow-sm flex items-center justify-center shrink-0">
            <Sparkles class="w-4 h-4" />
          </div>
          <div class="min-w-0">
            <p class="text-[11px] font-medium text-slate-muted leading-tight">Jornada activa</p>
            <p class="text-base font-bold text-slate-ink tabular-nums leading-tight mt-0.5 truncate">
              {{ awakeDuration ?? '--h --m' }}
            </p>
          </div>
        </div>
      </div>
    </section>

    <!-- Anti-Typo Warning for lastMealTime < 12:00 -->
    <section
      v-if="lastMealTypo"
      class="rounded-card border border-amber-300 bg-amber-50 p-3.5 shadow-sm flex items-center justify-between gap-3"
      role="alert"
    >
      <div class="flex items-start gap-2.5 min-w-0">
        <AlertTriangle class="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div class="text-xs text-amber-900">
          <p class="font-bold">Revisa la última ingesta ({{ currentLog.lastMealTime }})</p>
          <p class="mt-0.5 text-amber-800">{{ lastMealTypo.message }}</p>
        </div>
      </div>
      <button
        type="button"
        class="shrink-0 rounded-xl bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 active:scale-95 transition"
        @click="applyLastMealTypoFix"
      >
        Usar {{ lastMealTypo.suggestedTime }}
      </button>
    </section>

    <!-- 4 Quick Action Cards -->
    <section aria-label="Hitos diarios">
      <div class="flex items-center justify-between px-1 mb-2">
        <h2 class="text-xs font-bold uppercase tracking-wider text-slate-muted">
          Registro rápido de horarios
        </h2>
        <span v-if="lastSavedLabel" class="text-[11px] font-medium text-emerald-success">
          {{ lastSavedLabel }}
        </span>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <TimeActionCard
          title="Despertar"
          subtitle="Inicio del día"
          icon="wakeup"
          :model-value="currentLog.wakeUpTime"
          @update:model-value="updateTimeField('wakeUpTime', $event)"
          @stamp-now="stampNow('wakeUpTime')"
        />

        <TimeActionCard
          title="Primera ingesta"
          subtitle="Abre ventana"
          icon="first-meal"
          :model-value="currentLog.firstMealTime"
          @update:model-value="updateTimeField('firstMealTime', $event)"
          @stamp-now="stampNow('firstMealTime')"
        />

        <TimeActionCard
          title="Última ingesta"
          subtitle="Cierra ventana"
          icon="last-meal"
          :model-value="currentLog.lastMealTime"
          :has-warning="Boolean(lastMealTypo || eatingWindow?.isInvalid)"
          :is-midnight="eatingWindow?.crossesMidnight"
          @update:model-value="updateTimeField('lastMealTime', $event)"
          @stamp-now="stampNow('lastMealTime')"
        />

        <TimeActionCard
          title="Dormir"
          subtitle="Soporta +00:00"
          icon="sleep"
          :model-value="currentLog.sleepTime"
          :is-midnight="sleepIsMidnight"
          @update:model-value="updateTimeField('sleepTime', $event)"
          @stamp-now="stampNow('sleepTime')"
        />
      </div>
    </section>

    <!-- Peso diario Card -->
    <section class="health-card p-4">
      <div class="flex items-center justify-between gap-2 mb-3">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-xl bg-emerald-soft text-emerald-success flex items-center justify-center">
            <Scale class="w-4 h-4" />
          </div>
          <div>
            <h2 class="text-sm font-bold text-slate-ink leading-tight">Peso diario</h2>
            <p class="text-[11px] text-slate-muted">
              <template v-if="currentLog.weightTimestamp">
                Control personal · anotado a las {{ currentLog.weightTimestamp }}
              </template>
              <template v-else>
                Opcional · para tu seguimiento y gráficas mensuales
              </template>
            </p>
          </div>
        </div>

        <button
          v-if="currentLog.weightKg !== undefined"
          type="button"
          class="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition"
          aria-label="Borrar peso"
          @click="clearWeight"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <div class="relative">
        <input
          id="weight-kg-input"
          v-model="weightInput"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          placeholder="Ej. 98.40"
          class="field-input pr-12 text-lg font-bold tabular-nums"
          :class="weightError ? 'border-red-300 focus:border-red-500 focus:ring-red-200' : ''"
          @input="weightDirty = true"
          @blur="commitDrafts"
          @keyup.enter="commitDrafts"
        />
        <span
          class="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-muted"
        >
          kg
        </span>
      </div>
      <p v-if="weightError" class="mt-1.5 text-xs font-medium text-red-600">
        {{ weightError }}
      </p>
    </section>

    <!-- Notas / incidencias Card -->
    <section class="health-card p-4">
      <div class="flex items-center gap-2 mb-3">
        <div class="w-8 h-8 rounded-xl bg-teal-soft text-teal-primary flex items-center justify-center">
          <StickyNote class="w-4 h-4" />
        </div>
        <div>
          <h2 class="text-sm font-bold text-slate-ink leading-tight">Observaciones</h2>
          <p class="text-[11px] text-slate-muted">Se incluyen automáticamente en el formulario REGANE</p>
        </div>
      </div>

      <textarea
        id="daily-notes-input"
        v-model="notesInput"
        rows="2"
        placeholder="Ej. cena familiar, viaje, día de revisión..."
        class="field-input resize-none"
        @input="notesDirty = true"
        @blur="commitDrafts"
      />
      <p v-if="nextDayMealNote" class="mt-1.5 text-xs text-slate-muted">
        Al enviar, el estudio recibirá también esta aclaración: «{{ nextDayMealNote }}».
      </p>

      <div class="flex flex-wrap gap-1.5 mt-2.5">
        <button
          v-for="chip in quickNoteChips"
          :key="chip"
          type="button"
          class="px-2.5 py-1 rounded-full text-[11px] font-medium bg-soft-canvas text-slate-muted hover:bg-teal-soft hover:text-teal-deep transition"
          @click="appendQuickNote(chip)"
        >
          + {{ chip }}
        </button>
      </div>
    </section>

    <!-- Simplified Google Forms Submission Card -->
    <section class="health-card p-4 space-y-3">
      <div>
        <h2 class="text-sm font-bold text-slate-ink">Enviar al estudio REGANE</h2>
        <p class="text-[11px] text-slate-muted mt-0.5">
          <template v-if="currentLog.syncStatus === 'sent' && currentLog.sentAt">
            Enviado el {{ formatSentAt(currentLog.sentAt) }}.
          </template>
          <template v-else-if="currentLog.syncStatus === 'modified'">
            <strong>Has cambiado este día después de enviarlo.</strong> El estudio todavía tiene los
            datos anteriores: vuelve a enviarlo.
          </template>
          <template v-else-if="!isOnline">
            Sin conexión ahora mismo · tus datos están guardados en el dispositivo.
          </template>
          <template v-else-if="hasValidFormUrl">
            Abre el formulario de Google con todos tus datos ya rellenos: solo pulsa
            <strong>Siguiente → Enviar</strong>.
          </template>
          <template v-else>
            Primero pega en Ajustes el enlace del formulario que te dio el estudio REGANE.
          </template>
        </p>
      </div>

      <!-- Validation / blocking reason before sending (CU-ENV-01) -->
      <div
        v-if="sendBlockReason"
        class="rounded-xl px-3 py-2.5 text-xs flex items-center justify-between gap-2"
        :class="
          sendBlockReason.type === 'warning'
            ? 'bg-amber-50 border border-amber-200 text-amber-900'
            : 'bg-soft-canvas border border-gray-200/80 text-slate-muted'
        "
        role="status"
      >
        <div class="flex items-start gap-2 min-w-0">
          <AlertTriangle
            v-if="sendBlockReason.type === 'warning'"
            class="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
          />
          <span>{{ sendBlockReason.message }}</span>
        </div>
        <button
          v-if="!hasValidFormUrl"
          type="button"
          class="shrink-0 inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-teal-deep border border-amber-300 shadow-sm hover:bg-teal-soft transition"
          @click="activeTab = 'settings'"
        >
          <Settings2 class="w-3.5 h-3.5" />
          <span>Ajustes</span>
        </button>
      </div>

      <!-- Aviso no bloqueante: la hora puede ser correcta -->
      <p
        v-else-if="lastMealTypo"
        class="rounded-xl px-3 py-2.5 text-xs bg-amber-50 border border-amber-200 text-amber-900"
        role="status"
      >
        Última ingesta anotada a las {{ currentLog.lastMealTime }}. Si es correcta, puedes enviarlo
        igualmente.
      </p>

      <!-- Duplicate-send Confirmation Alert -->
      <div
        v-if="showDuplicateConfirm"
        class="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5"
      >
        <div class="flex items-start gap-2">
          <AlertTriangle class="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <p class="text-xs text-amber-900">
            <strong>
              <template v-if="formatSentAt(currentLog.sentAt)">
                Este día ya fue enviado el {{ formatSentAt(currentLog.sentAt) }}.
              </template>
              <template v-else>
                Este día ya está marcado como enviado.
              </template>
            </strong>
            El estudio puede recibir una segunda respuesta para este día. ¿Quieres abrir el
            formulario de nuevo?
          </p>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="flex-1 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-slate-ink hover:bg-amber-100/50 transition"
            @click="showDuplicateConfirm = false"
          >
            Cancelar
          </button>
          <button
            type="button"
            class="flex-1 rounded-xl bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 transition"
            @click="openPrefilledForm({ allowResend: true })"
          >
            Abrir de nuevo
          </button>
        </div>
      </div>

      <!-- Post-open confirmation prompt -->
      <div
        v-if="awaitingUserConfirmation"
        class="rounded-xl border border-emerald-success/30 bg-emerald-soft p-3.5 space-y-2.5"
      >
        <p class="text-xs text-slate-ink">
          Hemos abierto el formulario de Google en una pestaña nueva. Cuando pulses
          <strong>Siguiente → Enviar</strong> allí, confírmalo aquí abajo:
        </p>
        <button type="button" class="w-full btn-success" @click="confirmManualSent">
          <Check class="w-4 h-4" />
          <span>Ya lo he enviado en Google Forms</span>
        </button>
        <button type="button" class="w-full btn-secondary" @click="discardPendingConfirmation">
          No lo he enviado
        </button>
      </div>

      <!-- Feedback banner -->
      <div
        v-if="feedbackBanner"
        class="rounded-xl p-3 text-xs font-medium flex items-start justify-between gap-2"
        :class="{
          'bg-emerald-soft text-emerald-success border border-emerald-success/20':
            feedbackBanner.type === 'success',
          'bg-red-50 text-red-700 border border-red-200': feedbackBanner.type === 'error',
          'bg-teal-soft text-teal-dark border border-teal-primary/20':
            feedbackBanner.type === 'info',
        }"
      >
        <span>{{ feedbackBanner.message }}</span>
        <button type="button" class="opacity-70 hover:opacity-100" @click="feedbackBanner = null">
          <X class="w-3.5 h-3.5" />
        </button>
      </div>

      <!-- Single clean CTA button. Oculto hasta resolver el envío abierto: con dos formularios
           abiertos no se sabría cuál de las dos versiones se ha enviado -->
      <button
        v-if="!awaitingUserConfirmation"
        type="button"
        class="w-full"
        :class="currentLog.syncStatus === 'sent' && canSendToForm ? 'btn-success' : 'btn-primary'"
        :disabled="!canSendToForm"
        @click="openPrefilledForm()"
      >
        <ExternalLink class="w-4 h-4" />
        <span>
          {{
            currentLog.syncStatus === 'sent'
              ? 'Enviado · Abrir formulario de nuevo'
              : currentLog.syncStatus === 'modified'
                ? 'Reenviar cambios a Google Forms'
                : 'Enviar a Google Forms (pre-rellenado)'
          }}
        </span>
      </button>
    </section>
  </div>
</template>
