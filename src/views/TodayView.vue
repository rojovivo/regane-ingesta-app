<script setup lang="ts">
import { computed, ref, watch } from 'vue';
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
} from 'lucide-vue-next';
import TimeActionCard from '@/components/TimeActionCard.vue';
import SyncBadge from '@/components/SyncBadge.vue';
import { useReganeStore } from '@/composables/useReganeStore';
import { createEmptyDailyLog } from '@/db';
import type { DailyLog } from '@/types/regane';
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
import { buildPrefilledUrl, isValidGoogleFormUrl } from '@/services/googleForms';

const {
  logsByDate,
  formConfig,
  selectedDate,
  todayDate,
  pendingConfirmation,
  activeTab,
  isOnline,
  upsertLog,
  markSent,
  selectDate,
  stampNow: stampFieldNow,
} = useReganeStore();

const weightInput = ref<string | number>('');
const weightError = ref<string>('');
const notesInput = ref<string>('');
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
  ([date, weight, notes], previous) => {
    const previousDate = previous?.[0];
    const dateChanged = date !== previousDate;

    if (previousDate && dateChanged) {
      // El día puede cambiar solo (medianoche, volver a la app) con texto a medio escribir:
      // se guarda en el día en que se escribió, no en el nuevo.
      void saveDrafts(previousDate, String(weightInput.value ?? ''), notesInput.value);
      showDuplicateConfirm.value = false;
      feedbackBanner.value = null;
      lastSavedLabel.value = '';
      weightError.value = '';
    }

    const formattedWeight =
      typeof weight === 'number' && !Number.isNaN(weight) ? String(weight) : '';
    if (
      dateChanged ||
      (String(weightInput.value ?? '') !== formattedWeight &&
        document.activeElement?.id !== 'weight-kg-input')
    ) {
      weightInput.value = formattedWeight;
      weightError.value = '';
    }
    if (dateChanged || document.activeElement?.id !== 'daily-notes-input') {
      notesInput.value = notes ?? '';
    }
  },
  { immediate: true }
);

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
  field: 'wakeUpTime' | 'firstMealTime' | 'lastMealTime' | 'sleepTime',
  value: string | undefined
) {
  await upsertLog({
    date: selectedDate.value,
    [field]: value,
  });
  showSavedStamp();
}

async function stampNow(field: 'wakeUpTime' | 'firstMealTime' | 'lastMealTime' | 'sleepTime') {
  const { saved } = await stampFieldNow(field);
  if (saved) showSavedStamp();
}

function parseWeight(raw: string): number | null {
  const parsed = Number(raw.replace(',', '.').trim());
  return Number.isNaN(parsed) || parsed < 20 || parsed > 350 ? null : Number(parsed.toFixed(2));
}

async function saveDrafts(date: string, weightDraft: string, notesDraft: string) {
  const stored = logsByDate.value.get(date);
  const changes: Partial<DailyLog> = {};
  const weight = weightDraft.trim() ? parseWeight(weightDraft) : null;
  if (weight !== null && weight !== stored?.weightKg) {
    changes.weightKg = weight;
    changes.weightTimestamp = getCurrentTimeHHmmss();
  }
  const notes = notesDraft.trim();
  if (notes !== (stored?.notes ?? '')) changes.notes = notes || undefined;
  if (Object.keys(changes).length > 0) await upsertLog({ date, ...changes });
}

async function applyLastMealTypoFix() {
  if (!lastMealTypo.value) return;
  await updateTimeField('lastMealTime', lastMealTypo.value.suggestedTime);
}

async function commitWeight() {
  weightError.value = '';
  const draft = String(weightInput.value ?? '').trim();
  if (!draft) {
    if (currentLog.value.weightKg !== undefined) {
      await upsertLog({
        date: selectedDate.value,
        weightKg: undefined,
        weightTimestamp: undefined,
      });
      showSavedStamp();
    }
    return;
  }

  const rounded = parseWeight(draft);
  if (rounded === null) {
    weightError.value = 'Introduce un peso válido en kg (ej. 98.4 o 98,4).';
    return;
  }

  const changed = rounded !== currentLog.value.weightKg;
  weightInput.value = String(rounded);
  if (!changed) return;

  await upsertLog({
    date: selectedDate.value,
    weightKg: rounded,
    weightTimestamp: getCurrentTimeHHmmss(),
  });
  showSavedStamp();
}

async function clearWeight() {
  weightInput.value = '';
  weightError.value = '';
  await upsertLog({
    date: selectedDate.value,
    weightKg: undefined,
    weightTimestamp: undefined,
  });
  showSavedStamp();
}

async function commitNotes() {
  const cleaned = notesInput.value.trim();
  if ((currentLog.value.notes ?? '') === cleaned) return;
  await upsertLog({
    date: selectedDate.value,
    notes: cleaned || undefined,
  });
  showSavedStamp();
}

async function appendQuickNote(chip: string) {
  const existing = notesInput.value.trim();
  if (existing.toLowerCase().includes(chip.toLowerCase())) return;
  notesInput.value = existing ? `${existing}, ${chip.toLowerCase()}` : chip;
  await commitNotes();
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

async function handleOpenFormClick() {
  if (!canSendToForm.value) return;

  await commitWeight();
  await commitNotes();

  if (['sent', 'modified'].includes(currentLog.value.syncStatus)) {
    showDuplicateConfirm.value = true;
    return;
  }

  await openPrefilledForm();
}

async function openPrefilledForm() {
  showDuplicateConfirm.value = false;
  feedbackBanner.value = null;

  const saved = await upsertLog({ date: selectedDate.value });
  const url = buildPrefilledUrl(saved, formConfig.value);

  if (!url) {
    feedbackBanner.value = {
      type: 'error',
      message: 'No hay ningún enlace de formulario configurado. Revisa la pestaña Ajustes.',
    };
    return;
  }

  window.open(url, '_blank', 'noopener,noreferrer');
  pendingConfirmation.value = saved;
}

async function confirmManualSent() {
  const submitted = pendingConfirmation.value;
  if (!submitted) return;
  const updated = await markSent(submitted);
  pendingConfirmation.value = null;
  feedbackBanner.value =
    updated?.syncStatus === 'modified'
      ? {
          type: 'info',
          message:
            'Has cambiado datos después de abrir el formulario. Vuelve a enviarlo para que el estudio tenga la última versión.',
        }
      : { type: 'success', message: '¡Genial! Día marcado como enviado.' };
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
            class="text-xs font-semibold text-teal-primary hover:text-teal-dark px-2 py-1 rounded-lg bg-teal-soft transition"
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
          @blur="commitWeight"
          @keyup.enter="commitWeight"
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
        @blur="commitNotes"
      />

      <div class="flex flex-wrap gap-1.5 mt-2.5">
        <button
          v-for="chip in quickNoteChips"
          :key="chip"
          type="button"
          class="px-2.5 py-1 rounded-full text-[11px] font-medium bg-soft-canvas text-slate-muted hover:bg-teal-soft hover:text-teal-dark transition"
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
          class="shrink-0 inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-teal-dark border border-amber-300 shadow-sm hover:bg-teal-soft transition"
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
            @click="openPrefilledForm"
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

      <!-- Single clean CTA button -->
      <button
        type="button"
        class="w-full"
        :class="currentLog.syncStatus === 'sent' && canSendToForm ? 'btn-success' : 'btn-primary'"
        :disabled="!canSendToForm"
        @click="handleOpenFormClick"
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
