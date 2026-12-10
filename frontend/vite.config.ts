import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    host: true,
    /* Allow tunnel hosts (trycloudflare.com, loca.lt, …) — the site is
       shared with the teammate/judges through a public tunnel, and Vite
       blocks any Host it does not know. true = accept every host; this
       is a preview/dev server on the user's own laptop, not a public
       production host. */
    allowedHosts: true,
  },
  /* The production server (vite preview) serves this build — see
     aevum-prod.bat. Same port/host as the dev server so the URLs
     the user knows (localhost:5173, 100.64.0.1:5173) stay the same.
     strictPort: fail loudly if 5173 is taken instead of silently
     moving to another port. */
  preview: {
    port: 5173,
    host: true,
    strictPort: true,
    /* Same as server above: accept tunnel hosts (trycloudflare.com,
       loca.lt, …) so the public tunnel URL is not blocked. */
    allowedHosts: true,
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        /* Split the big third-party libs into their own chunks so the
           browser downloads/parses them in parallel and caches them
           separately from the app code. (Vite 8 / Rolldown wants
           manualChunks as a function.) The app's own code (the entry)
           stays lean; the content pages are lazy-loaded from App.tsx.
           Note: ethers is still imported by the entry (the home view
           reads the contract), so it is a separate chunk, not deferred
           — splitting it out of the app code is the safe win; fully
           deferring it would mean restructuring the wallet flow. */
        manualChunks: (id: string) => {
          if (id.includes('node_modules/ethers')) return 'ethers';
          if (
            id.includes('node_modules/react-dom') ||
            id.includes('node_modules/react/') ||
            id.includes('node_modules/scheduler')
          ) return 'react-vendor';
          return undefined;
        },
      },
    },
  },
});
