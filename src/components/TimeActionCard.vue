<script setup lang="ts">
import { computed, ref } from 'vue';
import { Clock, Moon, Sunrise, Utensils, UtensilsCrossed, X } from '@lucide/vue';

export type TimeCardIcon = 'wakeup' | 'first-meal' | 'last-meal' | 'sleep';

const props = withDefaults(
  defineProps<{
    title: string;
    subtitle?: string;
    modelValue?: string;
    icon: TimeCardIcon;
    isMidnight?: boolean;
    hasWarning?: boolean;
  }>(),
  {
    subtitle: '',
    modelValue: '',
    isMidnight: false,
    hasWarning: false,
  }
);

const emit = defineEmits<{
  'update:modelValue': [value: string | undefined];
  'stamp-now': [];
}>();

const timeInputRef = ref<HTMLInputElement | null>(null);

const iconMeta = computed(() => {
  switch (props.icon) {
    case 'wakeup':
      return {
        component: Sunrise,
        bg: 'bg-amber-50 text-amber-600',
      };
    case 'first-meal':
      return {
        component: Utensils,
        bg: 'bg-teal-soft text-teal-primary',
      };
    case 'last-meal':
      return {
        component: UtensilsCrossed,
        bg: 'bg-emerald-soft text-emerald-success',
      };
    case 'sleep':
      return {
        component: Moon,
        bg: 'bg-indigo-50 text-indigo-600',
      };
  }
});

const isFilled = computed(() => Boolean(props.modelValue));

function onTimeInputChange(event: Event) {
  const target = event.target as HTMLInputElement;
  emit('update:modelValue', target.value || undefined);
}

function clearTime() {
  emit('update:modelValue', undefined);
}

function openPicker() {
  const input = timeInputRef.value;
  if (!input) return;
  if (typeof input.showPicker === 'function') {
    try {
      input.showPicker();
      return;
    } catch {
      // Fallback to focus/click on browsers that restrict showPicker
    }
  }
  input.focus();
  input.click();
}
</script>

<template>
  <div
    class="health-card p-3.5 flex flex-col justify-between gap-3 transition-all duration-150"
    :class="[
      hasWarning
        ? 'ring-2 ring-amber-400/70 border-amber-300 bg-amber-50/30'
        : isFilled
          ? 'border-teal-primary/25'
          : 'hover:border-gray-200',
    ]"
  >
    <!-- Header row. En móviles estrechos se quitan iconos para que quepan los textos -->
    <div class="flex items-center gap-2 max-[374px]:gap-1.5">
      <div
        class="w-8 h-8 max-[374px]:w-7 max-[374px]:h-7 rounded-xl flex max-[359px]:hidden items-center justify-center shrink-0"
        :class="iconMeta.bg"
      >
        <component :is="iconMeta.component" class="w-4 h-4" />
      </div>
      <div class="min-w-0">
        <h3 class="text-xs font-semibold text-slate-ink leading-tight">
          {{ title }}
        </h3>
        <p v-if="subtitle" class="text-[11px] text-slate-muted leading-tight">
          {{ subtitle }}
        </p>
      </div>
    </div>

    <!-- Time value display -->
    <div class="flex items-center gap-1">
      <button
        type="button"
        class="flex-1 min-w-0 text-left group focus:outline-none"
        @click="openPicker"
      >
        <div class="flex items-baseline gap-1.5">
          <span
            class="text-2xl max-[359px]:text-xl max-[359px]:leading-none font-bold tracking-tight tabular-nums leading-none transition-colors"
            :class="isFilled ? 'text-slate-ink group-hover:text-teal-dark' : 'text-gray-300'"
          >
            {{ modelValue || '--:--' }}
          </span>
          <span
            v-if="isMidnight && isFilled"
            class="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-600"
            title="Pertenece al registro de hoy aunque pase de medianoche"
          >
            +1d
          </span>
        </div>
      </button>

      <button
        v-if="isFilled"
        type="button"
        class="p-1 -m-1 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition"
        :aria-label="`Borrar hora de ${title}`"
        @click="clearTime"
      >
        <X class="w-3.5 h-3.5" />
      </button>
    </div>

    <!-- Actions: Quick "Ahora" + native time input -->
    <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
      <button
        type="button"
        class="flex-1 inline-flex items-center justify-center gap-1 rounded-xl px-2.5 max-[359px]:px-1.5 py-2 text-xs font-semibold transition active:scale-[0.97]"
        :class="
          isFilled
            ? 'bg-teal-soft text-teal-deep hover:bg-teal-primary/15'
            : 'bg-teal-dark text-white hover:bg-teal-deep shadow-sm'
        "
        @click="emit('stamp-now')"
      >
        <Clock class="w-3.5 h-3.5 max-[374px]:hidden" />
        <span>Ahora</span>
      </button>

      <label
        class="relative inline-flex items-center justify-center rounded-xl border border-gray-200 bg-soft-canvas/80 px-2.5 max-[359px]:px-1.5 py-2 text-xs font-medium text-slate-muted hover:text-slate-ink hover:bg-gray-100 cursor-pointer transition"
        :title="`Elegir hora manual para ${title}`"
      >
        <span>Editar</span>
        <input
          ref="timeInputRef"
          type="time"
          :value="modelValue || ''"
          class="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
          :aria-label="`Hora de ${title}`"
          @input="onTimeInputChange"
        />
      </label>
    </div>
  </div>
</template>
