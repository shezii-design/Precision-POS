import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { Features as LightningFeatures, transform as lightningTransform } from 'lightningcss';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

function transpileCssForChrome109(code: string, filename: string, minify: boolean): string {
  const result = lightningTransform({
    filename,
    code: Buffer.from(code),
    minify,
    drafts: { customMedia: true },
    nonStandard: { deepSelectorCombinator: true },
    include: LightningFeatures.Nesting | LightningFeatures.MediaQueries,
    exclude:
      LightningFeatures.LogicalProperties |
      LightningFeatures.DirSelector |
      LightningFeatures.LightDark,
    targets: {
      chrome: 109 << 16,
      firefox: 109 << 16,
      safari: 15 << 16,
      ios_saf: 15 << 16,
    },
    errorRecovery: true,
  });

  // Tailwind v4 emits `--tw-gradient-position: to bottom right in oklab;` without @supports fallback;
  // Chrome 109 does not support gradient interpolation color spaces (`in oklab` / `in oklch`).
  return result.code
    .toString()
    .replace(
      /(--tw-gradient-position:\s*[^;}]+?)\s+in\s+(?:oklab|oklch|lab|lch|srgb(?:-linear)?|hsl|hwb)\b/gi,
      '$1'
    );
}

function chrome109CssCompatPlugin(): Plugin {
  let isBuild = false;
  return {
    name: 'chrome-109-css-compat',
    enforce: 'pre',
    configResolved(config) {
      isBuild = config.command === 'build';
    },
    transform(code, id) {
      if (id.includes('/.vite/') || /[?&](?:worker|sharedworker|raw|url)\b/.test(id)) return;
      const cleanId = id.split('?', 2)[0];
      if (!cleanId.endsWith('.css') && !id.includes('&lang.css')) return;
      if (code.includes('__vite__css') || code.includes('import.meta.hot')) return;
      return {
        code: transpileCssForChrome109(code, cleanId, isBuild),
        map: null,
      };
    },
    generateBundle(_options, bundle) {
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (fileName.endsWith('.css') && chunk.type === 'asset' && typeof chunk.source === 'string') {
          chunk.source = transpileCssForChrome109(chunk.source, fileName, true);
        }
      }
    },
  };
}

export default defineConfig(({ command }) => {
  return {
    base: command === 'build' ? './' : '/',
    plugins: [
      react(),
      tailwindcss(),
      chrome109CssCompatPlugin(),
    ],
    build: {
      target: 'chrome109',
      cssTarget: 'chrome109',
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
