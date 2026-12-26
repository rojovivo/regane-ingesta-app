<script setup lang="ts">
import { computed, ref } from 'vue';
import { ChevronLeft, ChevronRight } from '@lucide/vue';
import MonthCalendar from '@/components/MonthCalendar.vue';
import { formatMonthLabel, shiftYearMonth } from '@/services/timeUtils';
import type { DailyLog } from '@/types/regane';

const props = defineProps<{
  selectedDate: string;
  logsByDate: Map<string, DailyLog>;
  today: string;
}>();

const emit = defineEmits<{
  'select-date': [date: string];
}>();

const month = ref(props.selectedDate.slice(0, 7));
// Más allá del mes actual solo hay días futuros, que no se pueden elegir
const isLastMonth = computed(() => month.value >= props.today.slice(0, 7));
</script>

<template>
  <div class="space-y-3">
    <div class="flex items-center justify-between gap-2">
      <button
        type="button"
        class="btn-icon"
        aria-label="Mes anterior"
        @click="month = shiftYearMonth(month, -1)"
      >
        <ChevronLeft class="w-4 h-4" />
      </button>
      <p class="text-sm font-bold text-slate-ink" aria-live="polite">
        {{ formatMonthLabel(month) }}
      </p>
      <button
        type="button"
        class="btn-icon"
        aria-label="Mes siguiente"
        :disabled="isLastMonth"
        @click="month = shiftYearMonth(month, 1)"
      >
        <ChevronRight class="w-4 h-4" />
      </button>
    </div>
    <MonthCalendar
      :year-month="month"
      :logs-by-date="logsByDate"
      :today="today"
      :selected-date="selectedDate"
      @select-date="emit('select-date', $event)"
    />
  </div>
</template>
