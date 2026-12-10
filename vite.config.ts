import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

const { version } = JSON.parse(readFileSync('./package.json', 'utf8')) as { version: string };

/** A color custom property from the design tokens, so the manifest matches the app. */
function token(name: string): string {
  const css = readFileSync('./src/ui/styles/tokens.css', 'utf8');
  const value = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css)?.[1];
  if (value === undefined) throw new Error(`Token --${name} not found in tokens.css`);
  return value;
}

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
      // Registered by src/pwa/register.ts (workbox-window), which defers updates.
      injectRegister: false,
      manifest: {
        id: './',
        name: 'MindSightQuest',
        short_name: 'MindSightQuest',
        description: 'Solo perception practice with colors, Zener symbols and numbers.',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: token('color-ivory'),
        theme_color: token('color-forest'),
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      // The glob already precaches every icon; the plugin adds the manifest itself.
      includeManifestIcons: false,
      workbox: {
        // App shell, bundle (which holds the mode and target definitions) and every local
        // asset, so sessions run offline after the first load. Each entry carries a content
        // revision, so every build that changes a file installs a new worker whose cache
        // entries replace the old ones on activation (decision 60).
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        cacheId: 'mindsightquest',
        // Take control of the very first page load, so it works offline without a reload.
        // Updates still wait: no skipWaiting until the user taps "Update now" (registerType
        // 'prompt'; src/pwa/update-controller.ts).
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
      },
    }),
  ],
  preview: {
    port: 4173,
    strictPort: true,
  },
});
