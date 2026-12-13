import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.booktape.app',
  appName: 'BookTape',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#121212',
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
