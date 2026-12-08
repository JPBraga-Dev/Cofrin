import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const apiTarget = process.env.DEV_API_TARGET ?? "http://localhost:3001";
export default defineConfig({ plugins: [react()], server: { port: 5173, proxy: { "/api": apiTarget, "/avatars": apiTarget, "/covers": apiTarget } } });
