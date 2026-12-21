import {
  copyFileSync,
  createReadStream,
  existsSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const MUSIC_FILES = ['Music0.mp3', 'Music1.mp3', 'Music2.mp3', 'Music3.mp3'] as const;

const ALLOWED_VALUE_FILES = new Set([
  'rarities.ts',
  'petals.ts',
  'enemies.ts',
  'map.ts',
]);

/**
 * Local dev-server-only endpoint that lets Creative Mode save values/*.ts directly
 * to disk when running via `npm run dev`. Never bundled or active on static hosting.
 */
function editorDevSavePlugin(): Plugin {
  return {
    name: 'editor-dev-save',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__editor/capabilities', (_req, res) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ canWriteRepoFiles: true }));
      });

      server.middlewares.use('/__editor/save-values', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }

        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          try {
            const rawBody = Buffer.concat(chunks).toString('utf8');
            const parsed = JSON.parse(rawBody) as {
              files?: Record<string, unknown>;
            };
            const files = parsed.files;
            if (!files || typeof files !== 'object') {
              res.statusCode = 400;
              res.end(JSON.stringify({ ok: false, error: 'Missing files payload' }));
              return;
            }

            const written: string[] = [];
            for (const [fileName, content] of Object.entries(files)) {
              if (!ALLOWED_VALUE_FILES.has(fileName) || typeof content !== 'string') {
                continue;
              }
              const targetPath = resolve(__dirname, 'values', fileName);
              writeFileSync(targetPath, content, 'utf8');
              written.push(fileName);
            }

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, written }));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: false,
                error: err instanceof Error ? err.message : 'Failed to save values',
              }),
            );
          }
        });
      });
    },
  };
}

/**
 * Bundles JS and CSS inline into a self-contained HTML file (both dist/<target>
 * and root <target>) so each entry works:
 * - Directly via file:// by double-clicking index.html or editor.html
 * - On GitHub Pages at / (index.html) and /editor.html under any subpath
 */
function standaloneHtmlPlugin(targetFileName: 'index.html' | 'editor.html'): Plugin {
  let finalHtml = '';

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
        } else if (chunk.type === 'asset' && fileName === targetFileName) {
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

      // Inject inline styles into <head> and classic IIFE script at end of <body>.
      // Use function replacers so $-patterns ($&, $`, $') inside bundled JS/CSS are never expanded.
      if (cssCode) {
        html = html.replace(
          '</head>',
          () => `  <style>\n${cssCode}\n  </style>\n</head>`,
        );
      }
      html = html.replace(
        '</body>',
        () => `  <script>\n${safeJs}\n  </script>\n</body>`,
      );

      htmlAsset.source = html;
      finalHtml = html;
    },
    closeBundle() {
      if (finalHtml) {
        // Write standalone HTML at project root for direct file:// launching & root Pages hosting
        writeFileSync(resolve(__dirname, targetFileName), finalHtml, 'utf8');
      }
    },
  };
}

/**
 * Serves root Music*.mp3 files in Vite dev mode (with HTTP Range support for HTML5 audio)
 * and copies them into dist/ during production builds so GitHub Pages and vite preview work.
 */
function musicAssetsPlugin(): Plugin {
  const musicSet = new Set<string>(MUSIC_FILES);

  return {
    name: 'music-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = (req.url ?? '').split('?')[0];
        const fileName = rawUrl.replace(/^\/+/, '');
        if (!musicSet.has(fileName)) {
          next();
          return;
        }

        const filePath = resolve(__dirname, fileName);
        if (!existsSync(filePath)) {
          next();
          return;
        }

        const stat = statSync(filePath);
        const totalSize = stat.size;
        const range = req.headers.range;

        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Accept-Ranges', 'bytes');

        if (range) {
          const match = /bytes=(\d*)-(\d*)/.exec(range);
          const start = match && match[1] ? Number.parseInt(match[1], 10) : 0;
          const end =
            match && match[2] ? Number.parseInt(match[2], 10) : totalSize - 1;
          if (start >= totalSize || end >= totalSize || start > end) {
            res.statusCode = 416;
            res.setHeader('Content-Range', `bytes */${totalSize}`);
            res.end();
            return;
          }
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
          res.setHeader('Content-Length', String(end - start + 1));
          createReadStream(filePath, { start, end }).pipe(res);
          return;
        }

        res.statusCode = 200;
        res.setHeader('Content-Length', String(totalSize));
        createReadStream(filePath).pipe(res);
      });
    },
    closeBundle() {
      const distDir = resolve(__dirname, 'dist');
      for (const fileName of MUSIC_FILES) {
        const srcPath = resolve(__dirname, fileName);
        const destPath = resolve(distDir, fileName);
        if (existsSync(srcPath) && existsSync(distDir)) {
          copyFileSync(srcPath, destPath);
        }
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const isEditorBuild = mode === 'editor';
  const targetFileName: 'index.html' | 'editor.html' = isEditorBuild
    ? 'editor.html'
    : 'index.html';

  return {
    root: resolve(__dirname, 'src'),
    base: './',
    plugins: [
      editorDevSavePlugin(),
      musicAssetsPlugin(),
      standaloneHtmlPlugin(targetFileName),
    ],
    server: {
      port: 5173,
      open: false,
      fs: {
        allow: [__dirname],
      },
    },
    build: {
      outDir: resolve(__dirname, 'dist'),
      emptyOutDir: !isEditorBuild,
      target: 'es2022',
      sourcemap: false,
      cssCodeSplit: false,
      assetsInlineLimit: 1024 * 1024,
      rollupOptions: {
        input: resolve(__dirname, 'src', targetFileName),
        output: {
          format: 'iife',
          inlineDynamicImports: true,
        },
      },
    },
  };
});
