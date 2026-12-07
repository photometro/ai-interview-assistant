import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const markdownPackages = [
  '/node_modules/@a2ui/markdown-it/',
  '/node_modules/markdown-it/',
  '/node_modules/dompurify/',
  '/node_modules/entities/',
  '/node_modules/linkify-it/',
  '/node_modules/mdurl/',
  '/node_modules/uc.micro/',
];

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:4300' },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replaceAll('\\', '/');
          if (normalizedId.includes('/node_modules/@a2ui/react/')) return 'a2ui-react';
          if (normalizedId.includes('/node_modules/@a2ui/web_core/')) return 'a2ui-core';
          if (markdownPackages.some((packagePath) => normalizedId.includes(packagePath))) return 'a2ui-markdown';
          if (normalizedId.includes('/node_modules/lit/') || normalizedId.includes('/node_modules/@lit/')) return 'a2ui-lit';
          if (normalizedId.includes('/node_modules/@preact/signals-core/')) return 'a2ui-signals';
          if (normalizedId.includes('/node_modules/zod3/')) return 'a2ui-schema';
        },
      },
    },
  },
});
