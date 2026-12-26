<script setup lang="ts">
import { computed } from 'vue';
import { AlertCircle, CheckCircle2, Clock, FileEdit, RefreshCw } from 'lucide-vue-next';
import type { SyncStatus } from '@/types/regane';

const props = withDefaults(
  defineProps<{
    status: SyncStatus;
    compact?: boolean;
  }>(),
  {
    compact: false,
  }
);

const badgeConfig = computed(() => {
  switch (props.status) {
    case 'sent':
      return {
        label: 'Enviado',
        classes: 'bg-emerald-soft text-emerald-success border-emerald-success/20',
        icon: CheckCircle2,
      };
    case 'ready':
      return {
        label: 'Listo',
        classes: 'bg-teal-soft text-teal-dark border-teal-primary/20',
        icon: Clock,
      };
    case 'modified':
      return {
        label: 'Reenviar',
        classes: 'bg-amber-50 text-amber-800 border-amber-300',
        icon: RefreshCw,
      };
    case 'error':
      return {
        label: 'Error envío',
        classes: 'bg-red-50 text-red-600 border-red-200',
        icon: AlertCircle,
      };
    default:
      return {
        label: 'Borrador',
        classes: 'bg-gray-100 text-slate-muted border-gray-200/80',
        icon: FileEdit,
      };
  }
});
</script>

<template>
  <span
    class="inline-flex items-center gap-1.5 rounded-full border font-semibold whitespace-nowrap"
    :class="[
      badgeConfig.classes,
      compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs',
    ]"
  >
    <component :is="badgeConfig.icon" :class="compact ? 'w-3 h-3' : 'w-3.5 h-3.5'" />
    <span>{{ badgeConfig.label }}</span>
  </span>
</template>
