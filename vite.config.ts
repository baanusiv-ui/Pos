import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const VERIFIED_RENDER_BACKEND = 'https://paanagam-pos-supabase-candidate.onrender.com';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const rawApiBase = (env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const proxyTarget = (() => {
    if (!rawApiBase) return VERIFIED_RENDER_BACKEND;
    try {
      const parsed = new URL(rawApiBase);
      if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))) {
        return parsed.origin;
      }
    } catch {
      /* fall back to verified Render backend */
    }
    return VERIFIED_RENDER_BACKEND;
  })();
  return {
    plugins: [
      {
        name: 'reject-firebase-runtime',
        moduleParsed({ id }) {
          if (/\/node_modules\/(?:@firebase|firebase|firebase-admin)\//.test(id.replaceAll('\\', '/'))) {
            this.error('Firebase SDK is prohibited in the browser bundle (Supabase-only architecture).');
          }
        },
      },
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
        manifest: {
          id: '/',
          name: 'Paanagam Business OS',
          short_name: 'Paanagam OS',
          description:
            'Bilingual offline-first POS, ERP, Double-Entry Accounting, FIFO Inventory, and AI Business OS for Paanagam Cafe.',
          theme_color: '#6B1D2F',
          background_color: '#FAF6F0',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          navigateFallbackDenylist: [/^\/api(?:\/|$)/],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'disable-hmr-client-ws',
        apply: 'serve',
        transform(code: string, id: string) {
          if (
            id.replace(/\\/g, '/').endsWith('vite/dist/client/client.mjs')
          ) {
            return code.replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR disabled: WebSocket transport skipped */',
            );
          }
          return null;
        },
      },
      {
        name: 'block-api-spa-fallback',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const pathname = (req.url || '').split('?')[0];
            if ((pathname === '/api' || pathname.startsWith('/api/')) && !/^\/api\/candidate(?:\/|$)/.test(pathname)) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end(JSON.stringify({ok: false, error: 'API endpoint not proxied on this frontend server'}));
              return;
            }
            next();
          });
        },
        configurePreviewServer(server) {
          server.middlewares.use((req, res, next) => {
            const pathname = (req.url || '').split('?')[0];
            if ((pathname === '/api' || pathname.startsWith('/api/')) && !/^\/api\/candidate(?:\/|$)/.test(pathname)) {
              res.statusCode = 404;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store');
              res.end(JSON.stringify({ok: false, error: 'API endpoint not proxied on this frontend preview server'}));
              return;
            }
            next();
          });
        },
      },
    ],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: false,
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          candidate: path.resolve(__dirname, 'supabase-candidate.html'),
          expenses: path.resolve(__dirname, 'expenses.html'),
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      proxy: {
        '/api/candidate': {
          target: proxyTarget,
          changeOrigin: true,
          secure: true,
          timeout: 60000,
          proxyTimeout: 60000,
        },
      },
    },
    preview: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      proxy: {
        '/api/candidate': {
          target: proxyTarget,
          changeOrigin: true,
          secure: true,
          timeout: 60000,
          proxyTimeout: 60000,
        },
      },
    },
  };
});
