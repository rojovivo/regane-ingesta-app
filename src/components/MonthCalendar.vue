<script setup lang="ts">
import { computed } from 'vue';
import { CheckCircle2, CircleAlert, Clock } from '@lucide/vue';
import type { DailyLog } from '@/types/regane';
import { pad2 } from '@/services/timeUtils';

type DayCellStatus = 'sent' | 'pending' | 'missing' | 'future';

interface CalendarCell {
  date: string;
  day: number;
  status: DayCellStatus;
  isToday: boolean;
  isSelected: boolean;
  ariaLabel: string;
}

const props = defineProps<{
  yearMonth: string;
  logsByDate: Map<string, DailyLog>;
  today: string;
  /** Día que se está viendo, para resaltarlo */
  selectedDate?: string;
}>();

const emit = defineEmits<{
  'select-date': [date: string];
}>();

const weekDays = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

const calendarData = computed(() => {
  const [year, month] = props.yearMonth.split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const firstDayJs = new Date(year, month - 1, 1).getDay();
  const leadingBlanks = (firstDayJs + 6) % 7;
  const today = props.today;

  const cells: CalendarCell[] = [];
  let sentCount = 0;
  let pendingCount = 0;
  let missingCount = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${year}-${pad2(month)}-${pad2(day)}`;
    const isToday = date === today;
    const isSelected = date === props.selectedDate;
    const log = props.logsByDate.get(date);

    let status: DayCellStatus;
    let statusText: string;

    if (date > today) {
      status = 'future';
      statusText = 'Día futuro';
    } else if (log?.syncStatus === 'sent') {
      status = 'sent';
      statusText = 'Enviado';
      sentCount++;
    } else if (log) {
      status = 'pending';
      statusText =
        log.syncStatus === 'modified'
          ? 'Modificado después del envío, pendiente de reenviar'
          : 'Pendiente de enviar';
      pendingCount++;
    } else {
      status = 'missing';
      statusText = 'Sin datos';
      missingCount++;
    }

    cells.push({
      date,
      day,
      status,
      isToday,
      isSelected,
      ariaLabel: `${date} · ${statusText}${isSelected ? ' · Día que estás viendo' : ''}`,
    });
  }

  return {
    leadingBlanks,
    cells,
    sentCount,
    pendingCount,
    missingCount,
  };
});

function handleCellClick(cell: CalendarCell) {
  if (cell.status === 'future') return;
  emit('select-date', cell.date);
}
</script>

<template>
  <div class="pt-3 border-t border-gray-100 space-y-2.5">
    <!-- Weekday Headers -->
    <div class="grid grid-cols-7 gap-1 text-center">
      <span
        v-for="label in weekDays"
        :key="label"
        class="text-[11px] font-semibold text-slate-muted py-0.5"
      >
        {{ label }}
      </span>
    </div>

    <!-- Month Days Grid -->
    <div class="grid grid-cols-7 gap-1.5">
      <div
        v-for="blank in calendarData.leadingBlanks"
        :key="`blank-${blank}`"
        aria-hidden="true"
      />

      <button
        v-for="cell in calendarData.cells"
        :key="cell.date"
        type="button"
        :disabled="cell.status === 'future'"
        :aria-label="cell.ariaLabel"
        :title="cell.ariaLabel"
        class="h-11 rounded-xl border flex flex-col items-center justify-center gap-0.5 transition active:scale-95"
        :class="[
          cell.isSelected
            ? 'ring-2 ring-slate-ink'
            : cell.isToday
              ? 'ring-2 ring-teal-primary/60'
              : '',
          cell.status === 'sent'
            ? 'bg-emerald-soft border-emerald-success/25 text-slate-ink hover:brightness-95'
            : cell.status === 'pending'
              ? 'bg-teal-soft border-teal-primary/25 text-slate-ink hover:bg-teal-primary/15'
              : cell.status === 'missing'
                ? 'bg-soft-canvas/70 border-gray-200/80 text-slate-ink hover:bg-amber-50 hover:border-amber-300'
                : 'bg-transparent border-transparent text-gray-300 cursor-default active:scale-100',
        ]"
        @click="handleCellClick(cell)"
      >
        <span class="text-xs font-bold leading-none tabular-nums">
          {{ cell.day }}
        </span>

        <CheckCircle2
          v-if="cell.status === 'sent'"
          class="w-3.5 h-3.5 text-emerald-success"
        />
        <Clock
          v-else-if="cell.status === 'pending'"
          class="w-3.5 h-3.5 text-teal-primary"
        />
        <CircleAlert
          v-else-if="cell.status === 'missing'"
          class="w-3.5 h-3.5 text-amber-500"
        />
        <span v-else class="h-3.5" aria-hidden="true" />
      </button>
    </div>

    <!-- Compact Legend -->
    <div class="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-muted">
      <div class="flex items-center gap-3">
        <span class="inline-flex items-center gap-1">
          <CheckCircle2 class="w-3.5 h-3.5 text-emerald-success" />
          <span>Enviado ({{ calendarData.sentCount }})</span>
        </span>
        <span class="inline-flex items-center gap-1">
          <Clock class="w-3.5 h-3.5 text-teal-primary" />
          <span>Pendiente ({{ calendarData.pendingCount }})</span>
        </span>
        <span class="inline-flex items-center gap-1">
          <CircleAlert class="w-3.5 h-3.5 text-amber-500" />
          <span>Faltante ({{ calendarData.missingCount }})</span>
        </span>
      </div>
    </div>
  </div>
</template>
