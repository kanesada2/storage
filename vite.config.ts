/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run dev:https` でHTTPS配信（iOSのジャイロ許可に必要）。スマホからLAN経由でアクセスする。
export default defineConfig(({ mode }) => ({
  // 相対パスで出力し、Worker 上の /games/storage/ 配下で配信する（wrangler.jsonc の routes）
  base: './',
  build: { outDir: 'dist/games/storage', emptyOutDir: true },
  plugins: mode === 'https' ? [basicSsl()] : [],
  // cloudflared のクイックトンネル（npm run tunnel で vite と同時起動）経由のアクセスを許可
  server: { host: true, allowedHosts: ['.trycloudflare.com'] },
  test: { environment: 'node' },
}));
