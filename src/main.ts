import { createApp } from 'vue';
import { registerSW } from 'virtual:pwa-register';
import App from './App.vue';
import './assets/main.css';
import { installGlobalErrorHandlers } from '@/services/errorLogger';
import { useReganeStore } from '@/composables/useReganeStore';

registerSW({ immediate: true });

const app = createApp(App);
const { activeTab, selectedDate } = useReganeStore();

installGlobalErrorHandlers(app, () => `tab=${activeTab.value} | date=${selectedDate.value}`);

app.mount('#app');
