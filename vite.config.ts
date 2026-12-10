import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

const { version } = JSON.parse(readFileSync('./package.json', 'utf8')) as { version: string };

// Relative base: the app must not hard-code its eventual domain or path (SPEC).
export default defineConfig({
  base: './',
  // Stamped on stored sessions (src/main.tsx → <App appVersion>).
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    preact(),
    VitePWA({
      // `prompt` lets the app defer activating an update until no session is active (Phase 5).
      registerType: 'prompt',
      // Registration is wired up in Phase 5; until then the build emits the SW + manifest only.
      injectRegister: false,
      manifest: {
        name: 'MindSightQuest',
        short_name: 'MindSightQuest',
        description: 'Solo perception practice with colors, Zener symbols and numbers.',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#faf6ec',
        theme_color: '#1f3d2b',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
      },
    }),
  ],
  preview: {
    port: 4173,
    strictPort: true,
  },
});
