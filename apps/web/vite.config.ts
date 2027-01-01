import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  root: __dirname,
  plugins: [react()],
  build: { outDir: '../../dist/web', emptyOutDir: true },
  server: {
    proxy: Object.fromEntries(
      ['/login', '/logout', '/scores', '/shows', '/plan', '/policy/node', '/check', '/analysis', '/edits', '/model', '/certificates', '/studio/experiment'].map(
        (p) => [p, 'http://localhost:3000'],
      ),
    ),
  },
});
