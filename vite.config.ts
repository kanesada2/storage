/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run dev:https` でHTTPS配信（iOSのジャイロ許可に必要）。スマホからLAN経由でアクセスする。
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'https' ? [basicSsl()] : [],
  // cloudflared のクイックトンネル（npm run tunnel で vite と同時起動）経由のアクセスを許可
  server: { host: true, allowedHosts: ['.trycloudflare.com'] },
  test: { environment: 'node' },
}));
