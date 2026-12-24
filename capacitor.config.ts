import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.sudiptokumar.campusduty',
  appName: 'Campus Duty',
  webDir: 'dist',
  backgroundColor: '#121212',
  android: {
    allowMixedContent: false,
  },
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  plugins: {
    CapacitorHttp: { enabled: true },
  },
};

export default config;
