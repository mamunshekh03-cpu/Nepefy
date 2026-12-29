import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png', 'sounds/notification.wav'],
        manifest: {
          id: '/',
          name: 'Nepefy Exchange',
          short_name: 'Nepefy',
          description: 'Real-time USDT spot trading, fixed-term stake vaults, P2P escrow, and treasury ledger.',
          theme_color: '#07090e',
          background_color: '#07090e',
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
          // Load the Web Push handlers into the generated service worker so the
          // app can show OS-level notifications while it is closed.
          importScripts: ['/push-sw.js'],
          // Precache only the app shell (HTML/CSS/fonts/icons). The previous
          // glob {js,css,html,...} pulled every lazy route chunk (~2.3 MB in
          // total, including the admin console, trading and QR chunks nobody
          // opened yet) on the very first visit, which saturated mobile
          // connections and made the app feel like it was still loading.
          globPatterns: ['**/*.{html,css,ico,png,svg,woff,woff2}'],
          globIgnores: ['**/*.js'],
          navigateFallbackDenylist: [/^\/api\//, /^\/ws/, /^\/downloads\//],
          runtimeCaching: [
            {
              // Route chunks are cached after use, but always try the network
              // first so a stale deploy race can never leave a removed chunk
              // permanently cached as an HTML fallback response.
              urlPattern: /\/assets\/.*\.js$/i,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'app-chunks-v2',
                networkTimeoutSeconds: 3,
                expiration: {
                  maxEntries: 80,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: /\/assets\/.*\.(?:jpg|jpeg|png|webp|avif|svg)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'app-images',
                expiration: {
                  maxEntries: 40,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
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
          type: 'module',
        },
      }),
    ],
    build: {
      rollupOptions: {
        output: {
          // Split the rarely-changing React runtime into its own chunk so app
          // code updates don't force returning visitors to re-download it.
          manualChunks(id: string) {
            const normalized = id.replace(/\\/g, '/');
            if (
              normalized.includes('/node_modules/react-dom/') ||
              normalized.includes('/node_modules/react/')
            ) {
              return 'vendor-react';
            }
            return undefined;
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(process.cwd(), '.'),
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
