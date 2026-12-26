import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `BASE` is where the browser check serves the app.
export default defineConfig({ base: process.env.BASE || '/', plugins: [react()], build: { assetsInlineLimit: 0, modulePreload: { polyfill: false } } });
