import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export default defineConfig({
  root: 'src',
  plugins: [react(), tailwind()],
  build: { outDir: '../dist', emptyOutDir: true, rollupOptions: { output: { manualChunks(id) {
    if (/node_modules\/(echarts|zrender)\//.test(id)) return 'charts';
    if (id.includes('/node_modules/katex/')) return 'math';
  } } } },
  server: { proxy: { '/presentation': 'http://127.0.0.1:8000', '/api': { target: 'http://127.0.0.1:8000', ws: true } } },
});
