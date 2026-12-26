<script setup lang="ts">
import { ref } from 'vue';
import { ChevronDown, ChevronUp, Info } from 'lucide-vue-next';
import { APP_VERSION, RELEASES } from '@/services/appVersion';
import { formatDayMonthYear } from '@/services/timeUtils';

const showReleases = ref(false);
const currentRelease = RELEASES.find((release) => release.version === APP_VERSION);
</script>

<template>
  <section class="health-card p-4 space-y-3">
    <button
      type="button"
      class="w-full flex items-center justify-between gap-2 text-left"
      :aria-expanded="showReleases"
      @click="showReleases = !showReleases"
    >
      <div class="flex items-center gap-2.5">
        <div
          class="w-8 h-8 rounded-xl bg-soft-canvas text-slate-muted flex items-center justify-center shrink-0"
        >
          <Info class="w-4 h-4" />
        </div>
        <div>
          <h2 class="text-xs font-bold text-slate-ink">Novedades</h2>
          <p class="text-[11px] text-slate-muted">
            Versión {{ APP_VERSION }}
            <template v-if="currentRelease">· {{ formatDayMonthYear(currentRelease.date) }}</template>
          </p>
        </div>
      </div>
      <component
        :is="showReleases ? ChevronUp : ChevronDown"
        class="w-4 h-4 text-slate-muted shrink-0"
      />
    </button>

    <div v-if="showReleases" class="space-y-3 pt-3 border-t border-gray-100">
      <div v-for="release in RELEASES" :key="release.version">
        <h3 class="text-xs font-semibold text-slate-ink">
          {{ release.version }}
          <span class="font-normal text-slate-muted">· {{ formatDayMonthYear(release.date) }}</span>
        </h3>
        <ul class="mt-1 list-disc pl-4 space-y-0.5 text-xs text-slate-muted">
          <li v-for="change in release.changes" :key="change">{{ change }}</li>
        </ul>
      </div>
    </div>
  </section>
</template>
