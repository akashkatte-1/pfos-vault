import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function collectBuildAssetUrls(dir, baseDir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectBuildAssetUrls(full, baseDir, out);
    } else if (!entry.name.endsWith('.map') && entry.name !== 'sw.js') {
      const rel = '/' + path.relative(baseDir, full).replace(/\\/g, '/');
      out.push(rel);
    }
  }
  return out;
}

function injectSwManifestPlugin() {
  return {
    name: 'kosh-inject-sw-manifest',
    closeBundle() {
      const distDir = path.resolve(process.cwd(), 'dist');
      const swPath = path.join(distDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;
      const assets = Array.from(new Set(['/', ...collectBuildAssetUrls(distDir, distDir)]));
      const hash = crypto.createHash('sha1').update(assets.join('|')).digest('hex').slice(0, 10);
      let swContent = fs.readFileSync(swPath, 'utf8');
      swContent = swContent
        .replace('__KOSH_SW_VERSION__', `kosh-pwa-${hash}`)
        .replace('["__KOSH_PRECACHE_URLS__"]', JSON.stringify(assets));
      fs.writeFileSync(swPath, swContent, 'utf8');
    }
  };
}

export default defineConfig({
  plugins: [react(), injectSwManifestPlugin()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    minify: 'esbuild',
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          charts: ['chart.js', 'react-chartjs-2'],
          icons: ['lucide-react']
        }
      }
    }
  }
});
