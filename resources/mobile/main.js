import { createApp } from 'vue';
import { Capacitor } from '@capacitor/core';
import App from '../js/App.vue';
import '../css/app.css';
import '../css/readability.css';
import '../css/theme.css';
import './mobile.css';
createApp(App).mount('#app');
// Installata dalla schermata Home di Safari, l'app deve aprirsi anche senza rete.
if (import.meta.env.PROD && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
