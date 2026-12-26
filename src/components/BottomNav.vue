<script setup lang="ts">
import { BarChart3, CalendarCheck, ClipboardList, Settings } from 'lucide-vue-next';
import type { TabId } from '@/types/regane';

defineProps<{
  modelValue: TabId;
  pendingCount?: number;
}>();

const emit = defineEmits<{
  'update:modelValue': [tab: TabId];
}>();

const tabs: Array<{ id: TabId; label: string; icon: typeof CalendarCheck }> = [
  { id: 'today', label: 'Hoy', icon: CalendarCheck },
  { id: 'history', label: 'Historial', icon: ClipboardList },
  { id: 'stats', label: 'Estadísticas', icon: BarChart3 },
  { id: 'settings', label: 'Ajustes', icon: Settings },
];
</script>

<template>
  <nav
    class="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-gray-100 shadow-nav safe-bottom"
    aria-label="Navegación principal"
  >
    <div class="max-w-lg mx-auto grid grid-cols-4 px-2 pt-1.5 pb-1">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        class="relative flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl transition-colors"
        :class="
          modelValue === tab.id
            ? 'text-teal-primary'
            : 'text-slate-muted hover:text-slate-ink'
        "
        :aria-current="modelValue === tab.id ? 'page' : undefined"
        @click="emit('update:modelValue', tab.id)"
      >
        <span
          v-if="modelValue === tab.id"
          class="absolute top-0 w-8 h-0.5 rounded-full bg-teal-primary"
        />
        <span class="relative">
          <component
            :is="tab.icon"
            class="w-5 h-5 transition-transform duration-150"
            :class="modelValue === tab.id ? 'scale-105 stroke-[2.25]' : 'stroke-[1.8]'"
          />
          <span
            v-if="tab.id === 'history' && pendingCount && pendingCount > 0"
            class="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-teal-primary text-white text-[10px] font-bold flex items-center justify-center leading-none"
          >
            {{ pendingCount > 9 ? '9+' : pendingCount }}
          </span>
        </span>
        <span class="text-[11px]" :class="modelValue === tab.id ? 'font-semibold' : 'font-medium'">
          {{ tab.label }}
        </span>
      </button>
    </div>
  </nav>
</template>
