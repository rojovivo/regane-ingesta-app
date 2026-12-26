<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Moon,
  Scale,
  Sunrise,
  Trash2,
  Utensils,
  UtensilsCrossed,
} from 'lucide-vue-next';
import SyncBadge from '@/components/SyncBadge.vue';
import MonthCalendar from '@/components/MonthCalendar.vue';
import { needsSending, useReganeStore } from '@/composables/useReganeStore';
import {
  calculateEatingWindow,
  calculateMonthlySummaries,
  formatMonthLabel,
  formatSentAt,
  formatShortDate,
  formatSignedKg,
  getCurrentYearMonth,
  minutesToDurationLabel,
  shiftYearMonth,
} from '@/services/timeUtils';

const { logs, logsByDate, todayDate, openDateInToday, removeLog } = useReganeStore();

const selectedMonth = ref<string>(getCurrentYearMonth());
const showAllMonths = ref(false);
const confirmDeleteDate = ref<string | null>(null);

const filteredLogs = computed(() => {
  if (showAllMonths.value) {
    return logs.value;
  }
  return logs.value.filter((l) => l.date.startsWith(selectedMonth.value));
});

const monthSummary = computed(() => {
  const summaries = calculateMonthlySummaries(filteredLogs.value);
  return summaries.find((s) => s.yearMonth === selectedMonth.value) ?? null;
});

const pendingLogsInView = computed(() =>
  filteredLogs.value.filter((l) => needsSending(l.syncStatus))
);

function prevMonth() {
  showAllMonths.value = false;
  selectedMonth.value = shiftYearMonth(selectedMonth.value, -1);
}

function nextMonth() {
  showAllMonths.value = false;
  selectedMonth.value = shiftYearMonth(selectedMonth.value, 1);
}

function openNextPending() {
  const oldestPending = [...pendingLogsInView.value].sort((a, b) =>
    a.date.localeCompare(b.date)
  )[0];
  if (oldestPending) {
    openDateInToday(oldestPending.date);
  }
}

async function handleDelete(date: string) {
  await removeLog(date);
  confirmDeleteDate.value = null;
}
</script>

<template>
  <div class="space-y-4">
    <!-- Month Selector & Summary Card -->
    <section class="health-card p-4 space-y-3.5">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="w-8 h-8 rounded-xl border border-gray-200 bg-soft-canvas/70 flex items-center justify-center text-slate-ink hover:bg-gray-100 transition"
            aria-label="Mes anterior"
            @click="prevMonth"
          >
            <ChevronLeft class="w-4 h-4" />
          </button>

          <h2 class="text-sm font-bold text-slate-ink px-1.5">
            {{ showAllMonths ? 'Todos los registros' : formatMonthLabel(selectedMonth) }}
          </h2>

          <button
            type="button"
            class="w-8 h-8 rounded-xl border border-gray-200 bg-soft-canvas/70 flex items-center justify-center text-slate-ink hover:bg-gray-100 transition"
            aria-label="Mes siguiente"
            @click="nextMonth"
          >
            <ChevronRight class="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          class="text-xs font-semibold px-2.5 py-1.5 rounded-xl transition"
          :class="
            showAllMonths
              ? 'bg-teal-primary text-white'
              : 'bg-soft-canvas text-slate-muted hover:text-slate-ink'
          "
          @click="showAllMonths = !showAllMonths"
        >
          {{ showAllMonths ? 'Por mes' : 'Ver todo' }}
        </button>
      </div>

      <!-- Automatic Monthly Summary KPIs -->
      <div v-if="!showAllMonths && monthSummary" class="grid grid-cols-3 gap-2 pt-1">
        <div class="rounded-xl bg-soft-canvas/80 p-2.5">
          <p class="text-[11px] text-slate-muted">Registros</p>
          <p class="text-base font-bold text-slate-ink tabular-nums mt-0.5">
            {{ monthSummary.sentDays }}/{{ monthSummary.totalDays }}
          </p>
          <p class="text-[10px] text-slate-muted">enviados</p>
        </div>

        <div class="rounded-xl bg-teal-soft/70 p-2.5">
          <p class="text-[11px] text-teal-dark">Ventana media</p>
          <p class="text-base font-bold text-slate-ink tabular-nums mt-0.5">
            {{
              monthSummary.avgWindowMinutes !== null
                ? minutesToDurationLabel(monthSummary.avgWindowMinutes)
                : '--'
            }}
          </p>
          <p class="text-[10px] text-teal-dark/80">ingesta diaria</p>
        </div>

        <div class="rounded-xl bg-emerald-soft/70 p-2.5">
          <p class="text-[11px] text-emerald-success">Cambio peso</p>
          <p
            class="text-base font-bold tabular-nums mt-0.5"
            :class="
              monthSummary.weightDeltaKg !== null && monthSummary.weightDeltaKg <= 0
                ? 'text-emerald-success'
                : 'text-slate-ink'
            "
          >
            {{
              monthSummary.weightDeltaKg !== null
                ? formatSignedKg(monthSummary.weightDeltaKg)
                : '--'
            }}
          </p>
          <p class="text-[10px] text-slate-muted">
            {{ monthSummary.weightCount }} pesaje(s)
          </p>
        </div>
      </div>

      <!-- Monthly Interactive Calendar (CU-HIST-02) -->
      <MonthCalendar
        v-if="!showAllMonths"
        :year-month="selectedMonth"
        :logs-by-date="logsByDate"
        :today="todayDate"
        @select-date="openDateInToday"
      />

      <!-- Pending days quick jump -->
      <div
        v-if="pendingLogsInView.length > 0"
        class="pt-2 border-t border-gray-100 flex items-center justify-between gap-2"
      >
        <p class="text-xs text-slate-muted">
          <strong class="text-slate-ink">{{ pendingLogsInView.length }}</strong> día(s) pendientes de
          enviar
        </p>
        <button
          type="button"
          class="btn-primary py-2 px-3 text-xs"
          @click="openNextPending"
        >
          <span>Abrir siguiente</span>
          <ArrowRight class="w-3.5 h-3.5" />
        </button>
      </div>
    </section>

    <!-- Empty state -->
    <section
      v-if="filteredLogs.length === 0"
      class="health-card p-8 text-center space-y-2"
    >
      <p class="text-sm font-bold text-slate-ink">Sin registros en este periodo</p>
      <p class="text-xs text-slate-muted">
        Empieza registrando tus horarios en la pestaña Hoy o importa tus notas desde Google Keep en
        Ajustes.
      </p>
    </section>

    <!-- Daily Log List -->
    <section v-else class="space-y-2.5">
      <article
        v-for="log in filteredLogs"
        :key="log.date"
        class="health-card p-3.5 hover:shadow-card-hover transition cursor-pointer"
        @click="openDateInToday(log.date)"
      >
        <div class="flex items-start justify-between gap-2">
          <div>
            <p class="text-sm font-bold text-slate-ink">{{ formatShortDate(log.date) }}</p>
            <p class="text-[11px] text-slate-muted tabular-nums">{{ log.date }}</p>
          </div>

          <div class="flex items-center gap-2">
            <span
              v-if="calculateEatingWindow(log.firstMealTime, log.lastMealTime)"
              class="px-2 py-0.5 rounded-full bg-teal-soft text-teal-dark text-[11px] font-bold tabular-nums"
            >
              {{ calculateEatingWindow(log.firstMealTime, log.lastMealTime)?.formatted }}
            </span>
            <SyncBadge :status="log.syncStatus" compact />
          </div>
        </div>

        <!-- 4 Milestone Chips -->
        <div class="grid grid-cols-4 gap-1.5 mt-3">
          <div class="rounded-lg bg-soft-canvas/80 px-2 py-1.5 text-center">
            <Sunrise class="w-3 h-3 text-amber-600 mx-auto mb-0.5" />
            <p class="text-xs font-semibold text-slate-ink tabular-nums">
              {{ log.wakeUpTime || '--:--' }}
            </p>
          </div>
          <div class="rounded-lg bg-soft-canvas/80 px-2 py-1.5 text-center">
            <Utensils class="w-3 h-3 text-teal-primary mx-auto mb-0.5" />
            <p class="text-xs font-semibold text-slate-ink tabular-nums">
              {{ log.firstMealTime || '--:--' }}
            </p>
          </div>
          <div class="rounded-lg bg-soft-canvas/80 px-2 py-1.5 text-center">
            <UtensilsCrossed class="w-3 h-3 text-emerald-success mx-auto mb-0.5" />
            <p class="text-xs font-semibold text-slate-ink tabular-nums">
              {{ log.lastMealTime || '--:--' }}
            </p>
          </div>
          <div class="rounded-lg bg-soft-canvas/80 px-2 py-1.5 text-center">
            <Moon class="w-3 h-3 text-indigo-600 mx-auto mb-0.5" />
            <p class="text-xs font-semibold text-slate-ink tabular-nums">
              {{ log.sleepTime || '--:--' }}
            </p>
          </div>
        </div>

        <!-- Weight, Notes, Sent Date & Delete -->
        <div class="mt-2.5 flex items-end justify-between gap-2 text-xs">
          <div class="space-y-1 min-w-0">
            <div
              v-if="typeof log.weightKg === 'number' || log.notes"
              class="flex items-center gap-3 min-w-0"
            >
              <span
                v-if="typeof log.weightKg === 'number'"
                class="inline-flex items-center gap-1 font-semibold text-slate-ink tabular-nums shrink-0"
              >
                <Scale class="w-3.5 h-3.5 text-emerald-success" />
                {{ log.weightKg.toFixed(1) }} kg
              </span>
              <span v-if="log.notes" class="text-slate-muted truncate">
                {{ log.notes }}
              </span>
            </div>

            <p
              v-if="log.syncStatus === 'sent' && formatSentAt(log.sentAt)"
              class="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-success tabular-nums"
            >
              <CheckCircle2 class="w-3 h-3 shrink-0" />
              <span>Enviado el {{ formatSentAt(log.sentAt) }}</span>
            </p>
          </div>

          <div class="shrink-0" @click.stop>
            <template v-if="confirmDeleteDate === log.date">
              <div class="inline-flex items-center gap-1">
                <button
                  type="button"
                  class="px-2 py-1 rounded-lg bg-red-600 text-white text-[11px] font-semibold"
                  @click="handleDelete(log.date)"
                >
                  Borrar
                </button>
                <button
                  type="button"
                  class="px-2 py-1 rounded-lg bg-gray-100 text-slate-muted text-[11px] font-semibold"
                  @click="confirmDeleteDate = null"
                >
                  No
                </button>
              </div>
            </template>
            <button
              v-else
              type="button"
              class="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition"
              aria-label="Eliminar registro"
              @click="confirmDeleteDate = log.date"
            >
              <Trash2 class="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </article>
    </section>
  </div>
</template>
