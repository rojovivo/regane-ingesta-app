<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  BarElement,
  PointElement,
  Title,
  Tooltip,
  type ChartOptions,
} from 'chart.js';
import { Bar, Line } from 'vue-chartjs';
import { CalendarDays, Moon, Scale, Timer } from 'lucide-vue-next';
import { useReganeStore } from '@/composables/useReganeStore';
import {
  calculateAverageSleepMinutes,
  calculateEatingWindow,
  calculateMonthlySummaries,
  formatSignedKg,
  minutesToDurationLabel,
  minutesToHHmm,
} from '@/services/timeUtils';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

type RangeFilter = '7d' | '30d' | 'all';

const { logs, activeTab, goToToday } = useReganeStore();
const selectedRange = ref<RangeFilter>('30d');

const chronologicalLogs = computed(() => {
  const sorted = [...logs.value].sort((a, b) => a.date.localeCompare(b.date));
  if (selectedRange.value === 'all') return sorted;
  const days = selectedRange.value === '7d' ? 7 : 30;
  return sorted.slice(-days);
});

const windowPoints = computed(() => {
  return chronologicalLogs.value
    .map((log) => {
      const win = calculateEatingWindow(log.firstMealTime, log.lastMealTime);
      if (!win || win.isInvalid) return null;
      return {
        date: log.date,
        label: log.date.slice(5).split('-').reverse().join('/'),
        minutes: win.minutes,
        hours: Number((win.minutes / 60).toFixed(2)),
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);
});

const weightPoints = computed(() => {
  return chronologicalLogs.value
    .filter((l) => typeof l.weightKg === 'number' && !Number.isNaN(l.weightKg))
    .map((l) => ({
      date: l.date,
      label: l.date.slice(5).split('-').reverse().join('/'),
      weightKg: l.weightKg!,
    }));
});

const avgWindowLabel = computed(() => {
  if (windowPoints.value.length === 0) return '--';
  const avgMin =
    windowPoints.value.reduce((sum, p) => sum + p.minutes, 0) / windowPoints.value.length;
  return minutesToDurationLabel(avgMin);
});

const weightDelta = computed(() => {
  if (weightPoints.value.length < 2) return null;
  const first = weightPoints.value[0].weightKg;
  const last = weightPoints.value[weightPoints.value.length - 1].weightKg;
  return Number((last - first).toFixed(2));
});

const latestWeight = computed(() => {
  if (weightPoints.value.length === 0) return null;
  return weightPoints.value[weightPoints.value.length - 1].weightKg;
});

const avgSleepLabel = computed(() => {
  const avgMin = calculateAverageSleepMinutes(chronologicalLogs.value);
  return avgMin !== null ? minutesToHHmm(avgMin) : '--:--';
});

const sentPercent = computed(() => {
  if (chronologicalLogs.value.length === 0) return 0;
  const sent = chronologicalLogs.value.filter((l) => l.syncStatus === 'sent').length;
  return Math.round((sent / chronologicalLogs.value.length) * 100);
});

const monthlySummaries = computed(() => calculateMonthlySummaries(logs.value));

const windowChartData = computed(() => ({
  labels: windowPoints.value.map((p) => p.label),
  datasets: [
    {
      label: 'Ventana (horas)',
      data: windowPoints.value.map((p) => p.hours),
      backgroundColor: '#1FA3A8',
      hoverBackgroundColor: '#178387',
      borderRadius: 8,
      maxBarThickness: 28,
    },
  ],
}));

const windowChartOptions: ChartOptions<'bar'> = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: '#111827',
      padding: 10,
      cornerRadius: 10,
      callbacks: {
        label: (ctx) => {
          const hrs = Number(ctx.raw ?? 0);
          return `Ventana: ${minutesToDurationLabel(hrs * 60)}`;
        },
      },
    },
  },
  scales: {
    x: {
      grid: { display: false },
      ticks: { color: '#6B7280', font: { size: 11 } },
    },
    y: {
      beginAtZero: true,
      suggestedMax: 14,
      grid: { color: '#F3F5F7' },
      ticks: {
        color: '#6B7280',
        font: { size: 11 },
        callback: (v) => `${v}h`,
      },
    },
  },
};

const weightChartData = computed(() => ({
  labels: weightPoints.value.map((p) => p.label),
  datasets: [
    {
      label: 'Peso (kg)',
      data: weightPoints.value.map((p) => p.weightKg),
      borderColor: '#2E9E68',
      backgroundColor: 'rgba(46, 158, 104, 0.14)',
      fill: true,
      tension: 0.32,
      pointBackgroundColor: '#FFFFFF',
      pointBorderColor: '#2E9E68',
      pointBorderWidth: 2,
      pointRadius: 4,
      pointHoverRadius: 6,
    },
  ],
}));

const weightChartOptions: ChartOptions<'line'> = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: '#111827',
      padding: 10,
      cornerRadius: 10,
      callbacks: {
        label: (ctx) => `Peso: ${Number(ctx.raw ?? 0).toFixed(2)} kg`,
      },
    },
  },
  scales: {
    x: {
      grid: { display: false },
      ticks: { color: '#6B7280', font: { size: 11 } },
    },
    y: {
      grid: { color: '#F3F5F7' },
      ticks: {
        color: '#6B7280',
        font: { size: 11 },
        callback: (v) => `${v} kg`,
      },
    },
  },
};
</script>

<template>
  <div class="space-y-4">
    <!-- Range Filter -->
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-sm font-bold text-slate-ink">Resumen y tendencias</h2>
      <div class="inline-flex rounded-xl bg-white p-1 shadow-card border border-gray-100">
        <button
          v-for="opt in [
            { id: '7d', label: '7 días' },
            { id: '30d', label: '30 días' },
            { id: 'all', label: 'Todo' },
          ] as const"
          :key="opt.id"
          type="button"
          class="px-3 py-1 rounded-lg text-xs font-semibold transition"
          :class="
            selectedRange === opt.id
              ? 'bg-teal-primary text-white shadow-sm'
              : 'text-slate-muted hover:text-slate-ink'
          "
          @click="selectedRange = opt.id"
        >
          {{ opt.label }}
        </button>
      </div>
    </div>

    <!-- Empty state -->
    <section v-if="logs.length === 0" class="health-card p-8 text-center space-y-3">
      <p class="text-sm font-bold text-slate-ink">Todavía no hay datos para analizar</p>
      <p class="text-xs text-slate-muted">
        Registra tus primeros días en Hoy o importa tu historial desde Google Keep en Ajustes.
      </p>
      <div class="flex justify-center gap-2 pt-1">
        <button type="button" class="btn-primary py-2 text-xs" @click="goToToday">
          Ir a Hoy
        </button>
        <button type="button" class="btn-secondary py-2 text-xs" @click="activeTab = 'settings'">
          Importar / Demo
        </button>
      </div>
    </section>

    <template v-else>
      <!-- KPI Grid -->
      <section class="grid grid-cols-2 gap-3">
        <div class="health-card p-3.5">
          <div class="flex items-center gap-2 text-teal-primary">
            <Timer class="w-4 h-4" />
            <span class="text-xs font-semibold text-slate-muted">Ventana media</span>
          </div>
          <p class="text-2xl font-bold text-slate-ink tabular-nums mt-2">{{ avgWindowLabel }}</p>
          <p class="text-[11px] text-slate-muted mt-0.5">
            {{ windowPoints.length }} día(s) con ventana
          </p>
        </div>

        <div class="health-card p-3.5">
          <div class="flex items-center gap-2 text-emerald-success">
            <Scale class="w-4 h-4" />
            <span class="text-xs font-semibold text-slate-muted">Evolución peso</span>
          </div>
          <p
            class="text-2xl font-bold tabular-nums mt-2"
            :class="
              weightDelta !== null && weightDelta <= 0 ? 'text-emerald-success' : 'text-slate-ink'
            "
          >
            {{ weightDelta !== null ? formatSignedKg(weightDelta) : '--' }}
          </p>
          <p class="text-[11px] text-slate-muted mt-0.5">
            {{ latestWeight !== null ? `Último: ${latestWeight.toFixed(1)} kg` : 'Sin pesajes' }}
          </p>
        </div>

        <div class="health-card p-3.5">
          <div class="flex items-center gap-2 text-teal-primary">
            <CalendarDays class="w-4 h-4" />
            <span class="text-xs font-semibold text-slate-muted">Días registrados</span>
          </div>
          <p class="text-2xl font-bold text-slate-ink tabular-nums mt-2">
            {{ chronologicalLogs.length }}
          </p>
          <p class="text-[11px] text-emerald-success font-medium mt-0.5">
            {{ sentPercent }}% enviados a Forms
          </p>
        </div>

        <div class="health-card p-3.5">
          <div class="flex items-center gap-2 text-indigo-600">
            <Moon class="w-4 h-4" />
            <span class="text-xs font-semibold text-slate-muted">Media dormir</span>
          </div>
          <p class="text-2xl font-bold text-slate-ink tabular-nums mt-2">{{ avgSleepLabel }}</p>
          <p class="text-[11px] text-slate-muted mt-0.5">Ajustado a medianoche</p>
        </div>
      </section>

      <!-- Eating Window Chart -->
      <section class="health-card p-4">
        <div class="flex items-center justify-between mb-3">
          <div>
            <h3 class="text-sm font-bold text-slate-ink">Ventana de ingesta</h3>
            <p class="text-[11px] text-slate-muted">Duración diaria entre primera y última ingesta</p>
          </div>
          <span class="w-2.5 h-2.5 rounded-full bg-teal-primary" />
        </div>

        <div v-if="windowPoints.length > 0" class="h-52">
          <Bar :data="windowChartData" :options="windowChartOptions" />
        </div>
        <p v-else class="text-xs text-slate-muted py-6 text-center">
          Completa Primera y Última ingesta para ver la gráfica.
        </p>
      </section>

      <!-- Weight Evolution Chart -->
      <section class="health-card p-4">
        <div class="flex items-center justify-between mb-3">
          <div>
            <h3 class="text-sm font-bold text-slate-ink">Evolución de peso</h3>
            <p class="text-[11px] text-slate-muted">Tendencia en kilogramos</p>
          </div>
          <span class="w-2.5 h-2.5 rounded-full bg-emerald-success" />
        </div>

        <div v-if="weightPoints.length >= 2" class="h-52">
          <Line :data="weightChartData" :options="weightChartOptions" />
        </div>
        <p v-else class="text-xs text-slate-muted py-6 text-center">
          Registra al menos 2 pesajes para visualizar la curva de evolución.
        </p>
      </section>

      <!-- Automatic Monthly Weight Summary -->
      <section v-if="monthlySummaries.length > 0" class="health-card p-4">
        <h3 class="text-sm font-bold text-slate-ink mb-3">Resumen mensual automático</h3>
        <div class="divide-y divide-gray-100">
          <div
            v-for="m in monthlySummaries"
            :key="m.yearMonth"
            class="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
          >
            <div>
              <p class="text-sm font-semibold text-slate-ink">{{ m.label }}</p>
              <p class="text-[11px] text-slate-muted">
                {{ m.totalDays }} días ·
                <template v-if="m.firstWeightKg !== null && m.lastWeightKg !== null">
                  {{ m.firstWeightKg.toFixed(1) }} → {{ m.lastWeightKg.toFixed(1) }} kg
                </template>
                <template v-else>Sin pesajes</template>
              </p>
            </div>

            <span
              class="px-2.5 py-1 rounded-full text-xs font-bold tabular-nums"
              :class="
                m.weightDeltaKg !== null && m.weightDeltaKg < 0
                  ? 'bg-emerald-soft text-emerald-success'
                  : m.weightDeltaKg !== null && m.weightDeltaKg > 0
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-gray-100 text-slate-muted'
              "
            >
              {{ m.weightDeltaKg !== null ? formatSignedKg(m.weightDeltaKg) : '—' }}
            </span>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
