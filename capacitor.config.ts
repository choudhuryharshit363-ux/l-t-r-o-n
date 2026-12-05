import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.vela.assistant',
  appName: 'Vela',
  webDir: 'dist',
  server: {
    // Load the existing Netlify deployment so the app uses its live /api backend.
    url: 'https://l-t-r-o-n.netlify.app',
    cleartext: false,
    allowNavigation: ['l-t-r-o-n.netlify.app'],
  },
};

export default config;
