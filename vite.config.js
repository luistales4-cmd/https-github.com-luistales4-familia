import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  // Project root (where index.html lives)
  root: '.',
  // Base public path – using relative paths so the app works if deployed under a sub‑path
  base: './',
  // Build output configuration
  build: {
    outDir: 'dist',
    rollupOptions: {
      // Entry point for the SPA
      input: 'index.html',
    },
    // Enable source maps for better debugging (optional)
    sourcemap: true,
  },
  // Resolve aliases for cleaner imports
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // Optimize dependencies (optional, helps with faster dev server)
  optimizeDeps: {
    include: [],
  },
});
