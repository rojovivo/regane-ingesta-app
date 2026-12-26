<script setup lang="ts">
import { computed, onErrorCaptured, onMounted, ref, watch } from 'vue';
import { Activity, CheckCircle2, WifiOff, X } from 'lucide-vue-next';
import BackupReminder from '@/components/BackupReminder.vue';
import BottomNav from '@/components/BottomNav.vue';
import TodayView from '@/views/TodayView.vue';
import HistoryView from '@/views/HistoryView.vue';
import StatsView from '@/views/StatsView.vue';
import SettingsView from '@/views/SettingsView.vue';
import { useReganeStore } from '@/composables/useReganeStore';
import { logAppError } from '@/services/errorLogger';

const {
  activeTab,
  selectedDate,
  isLoaded,
  isOnline,
  pendingSyncCount,
  shortcutNotice,
  initStore,
  selectTab,
  goToToday,
  clearShortcutNotice,
} = useReganeStore();
const viewError = ref<string | null>(null);

onMounted(() => {
  initStore();
});

watch(activeTab, () => {
  viewError.value = null;
});

onErrorCaptured((err, instance, info) => {
  const componentName =
    (instance?.$options as { name?: string; __name?: string } | undefined)?.name ||
    (instance?.$options as { name?: string; __name?: string } | undefined)?.__name ||
    'unknown';
  void logAppError({
    source: 'vue:onErrorCaptured',
    error: err,
    context: `tab=${activeTab.value} | date=${selectedDate.value} | component=${componentName} | hook=${info}`,
  });
  viewError.value = err instanceof Error ? err.message : String(err);
  return false;
});

const headerSubtitle = computed(() => {
  switch (activeTab.value) {
    case 'today':
      return 'Registro diario de ventana de ingesta';
    case 'history':
      return 'Historial mensual y sincronización';
    case 'stats':
      return 'Indicadores y evolución de peso';
    case 'settings':
      return 'Google Forms y copias locales';
  }
});
</script>

<template>
  <div class="min-h-dvh bg-soft-canvas text-slate-ink flex flex-col">
    <!-- Compact Top Bar -->
    <header class="sticky top-0 z-20 bg-soft-canvas/90 backdrop-blur-md border-b border-gray-200/60">
      <div class="max-w-lg mx-auto px-4 py-3 flex items-center justify-between gap-3">
        <button
          type="button"
          class="flex items-center gap-2.5 min-w-0 text-left rounded-xl -ml-1 px-1 py-0.5 hover:bg-gray-200/50 active:scale-[0.98] transition"
          aria-label="Ir a Hoy"
          @click="goToToday"
        >
          <div
            class="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-primary to-emerald-success text-white flex items-center justify-center shadow-sm shrink-0"
          >
            <Activity class="w-5 h-5" />
          </div>
          <div class="min-w-0">
            <h1 class="text-base font-bold tracking-tight text-slate-ink leading-tight">
              REGANE
            </h1>
            <p class="text-[11px] text-slate-muted leading-tight truncate">
              {{ headerSubtitle }}
            </p>
          </div>
        </button>

        <span
          v-if="!isOnline"
          class="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 px-2.5 py-1 text-[11px] font-semibold shrink-0"
        >
          <WifiOff class="w-3 h-3" />
          Offline
        </span>
      </div>
    </header>

    <!-- Main Content Area -->
    <main class="flex-1 max-w-lg w-full mx-auto px-4 pt-4 pb-24">
      <div
        v-if="shortcutNotice"
        class="mb-4 rounded-card border border-emerald-success/25 bg-emerald-soft px-3.5 py-3 text-xs font-medium text-emerald-success flex items-center justify-between gap-2 shadow-sm"
        role="status"
      >
        <div class="flex items-center gap-2 min-w-0">
          <CheckCircle2 class="w-4 h-4 shrink-0" />
          <span>{{ shortcutNotice }}</span>
        </div>
        <button
          type="button"
          class="p-1 rounded-lg hover:bg-emerald-success/10 shrink-0"
          aria-label="Cerrar aviso"
          @click="clearShortcutNotice"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>

      <div v-if="!isLoaded" class="health-card p-8 text-center text-sm text-slate-muted">
        Cargando registros locales...
      </div>
      <div
        v-else-if="viewError"
        class="health-card p-5 border-red-200 bg-red-50 text-red-700 space-y-2.5"
      >
        <p class="text-sm font-bold">Ha ocurrido un error al mostrar esta vista</p>
        <p class="text-xs font-mono break-all">{{ viewError }}</p>
        <p class="text-[11px] text-red-600/90">
          El detalle se ha guardado automáticamente en el registro de errores (Ajustes).
        </p>
        <div class="flex flex-wrap gap-2 pt-1">
          <button type="button" class="btn-secondary py-2 text-xs" @click="viewError = null">
            Reintentar
          </button>
          <button
            type="button"
            class="btn-secondary py-2 text-xs"
            @click="
              viewError = null;
              activeTab = 'settings';
            "
          >
            Ver log en Ajustes
          </button>
        </div>
      </div>
      <template v-else>
        <BackupReminder v-if="activeTab === 'today'" />
        <TodayView v-if="activeTab === 'today'" />
        <HistoryView v-else-if="activeTab === 'history'" />
        <StatsView v-else-if="activeTab === 'stats'" />
        <SettingsView v-else />
      </template>
    </main>

    <!-- Fixed 4-Tab Bottom Bar -->
    <BottomNav
      :model-value="activeTab"
      :pending-count="pendingSyncCount"
      @update:model-value="selectTab"
    />
  </div>
</template>
