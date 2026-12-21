import { defineConfig, type Plugin } from 'vite';

/**
 * Bundles JS and CSS inline into a self-contained dist/index.html so the game works:
 * - On GitHub Pages at / (index.html) under any subpath
 * - Directly via file:// by opening dist/index.html (no ES-module CORS issues)
 */
function standaloneHtmlPlugin(): Plugin {
  return {
    name: 'standalone-html',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      let jsCode = '';
      let cssCode = '';
      let htmlAssetKey = '';

      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type === 'chunk' && chunk.isEntry) {
          jsCode += chunk.code;
          delete bundle[fileName];
        } else if (chunk.type === 'asset' && fileName.endsWith('.css')) {
          cssCode += typeof chunk.source === 'string' ? chunk.source : '';
          delete bundle[fileName];
        } else if (chunk.type === 'asset' && fileName === 'index.html') {
          htmlAssetKey = fileName;
        }
      }

      if (!htmlAssetKey) {
        return;
      }

      const htmlAsset = bundle[htmlAssetKey];
      if (htmlAsset.type !== 'asset' || typeof htmlAsset.source !== 'string') {
        return;
      }

      let html = htmlAsset.source;

      // Remove external module script & stylesheet tags emitted by Vite
      html = html.replace(/<script\b[^>]*type="module"[^>]*><\/script>\s*/gi, '');
      html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*>\s*/gi, '');

      // Escape closing script tags inside the JS bundle
      const safeJs = jsCode.replace(/<\/script>/gi, '<\\/script>');

      // Inject inline styles into <head> and classic IIFE script at end of <body>
      if (cssCode) {
        html = html.replace('</head>', `  <style>\n${cssCode}\n  </style>\n</head>`);
      }
      html = html.replace('</body>', `  <script>\n${safeJs}\n  </script>\n</body>`);

      htmlAsset.source = html;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [standaloneHtmlPlugin()],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    cssCodeSplit: false,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
      },
    },
  },
});
