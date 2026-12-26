<script setup lang="ts">
import { Download, ShieldAlert } from 'lucide-vue-next';
import { useReganeStore } from '@/composables/useReganeStore';

const { backupReminder, downloadBackup, snoozeBackupReminder } = useReganeStore();
</script>

<template>
  <section
    v-if="backupReminder"
    class="mb-4 rounded-card border border-amber-300 bg-amber-50 p-3.5 shadow-sm space-y-3"
    aria-label="Recordatorio de copia de seguridad"
  >
    <div class="flex items-start gap-2.5">
      <ShieldAlert class="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
      <div class="text-xs text-amber-900">
        <p class="font-bold">
          {{
            backupReminder.daysSinceBackup === null
              ? 'Todavía no has guardado ninguna copia'
              : `Llevas ${backupReminder.daysSinceBackup} días sin guardar una copia`
          }}
        </p>
        <p class="mt-0.5 text-amber-800">
          Tus registros solo están en este dispositivo. Si lo pierdes o desinstalas la app, se
          borran.
        </p>
      </div>
    </div>
    <div class="flex gap-2">
      <button type="button" class="flex-1 btn-secondary py-2 text-xs" @click="snoozeBackupReminder">
        Más tarde
      </button>
      <button type="button" class="flex-1 btn-primary py-2 text-xs" @click="downloadBackup">
        <Download class="w-3.5 h-3.5" />
        <span>Guardar copia</span>
      </button>
    </div>
  </section>
</template>
