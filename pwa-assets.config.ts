import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// `npm run icons` regenerates favicon.ico, pwa-*.png, maskable and apple-touch icons
// into public/ from this single source SVG. Padding uses the forest-green theme color so
// maskable/apple icons have no white ring when the launcher crops them.
const FOREST = '#1f3d2b';

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background: FOREST } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background: FOREST } },
  },
  images: ['public/icon-source.svg'],
});
