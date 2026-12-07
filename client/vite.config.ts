import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
// @ts-expect-error (a plain .mjs shared with scripts/upload-assets.mjs)
import { assetHashes } from '../scripts/assetHashes.mjs';
import { defineConfig, type Plugin } from 'vite';

/** Write dist/build-id so the server can advertise the same id the client was built with. */
function emitBuildId(buildId: string): Plugin {
  return {
    name: 'emit-build-id',
    closeBundle() {
      if (!buildId) return;
      const dir = resolve(__dirname, 'dist');
      mkdirSync(dir, { recursive: true });
      writeFileSync(resolve(dir, 'build-id'), buildId);
    },
  };
}

export default defineConfig(({ command }) => {
  // Prefer Render's commit; on `vite build` without it, a timestamp so production always has a non-empty id.
  const buildId = process.env.RENDER_GIT_COMMIT || (command === 'build' ? `b${Date.now().toString(36)}` : '');
  // On Render (or with ASSET_CDN set) every asset comes from Cloudflare R2 at assets.chenlin9.com, each linked by its
  // content fingerprint (scripts/assetHashes.mjs; uploaded by scripts/upload-assets.mjs): not our server's bandwidth
  // (~100 GB a month), and a link only changes when its file does, so browsers keep them from deploy to deploy.
  // Elsewhere (npm run dev) it's empty and everything comes from our own server.
  const cdn = process.env.ASSET_CDN ?? (process.env.RENDER_GIT_COMMIT ? 'https://assets.chenlin9.com' : '');

  return {
    server: {
      port: 5173,
      proxy: {
        '/ws': { target: 'ws://localhost:8787', ws: true },
        '/api': 'http://localhost:8787',
        '/debugs': 'http://localhost:8787',
      },
    },
    build: { target: ['es2022', 'safari15'], chunkSizeWarningLimit: 1200 }, // (safari15: syntax older iPhones can't read, lowered or left to fail only where it runs, not the whole game at its loading: a lookbehind in a regex stopped iOS 16.3 dead)
    plugins: [emitBuildId(buildId)],
    // On Render the build knows its repo and commit: the big files (statue models, chants) are then fetched from jsDelivr,
    // the free CDN for public GitHub repos, pinned to this very commit, instead of using up the server's bandwidth.
    // Elsewhere (npm run dev) it's empty and everything comes from our own server.
    define: {
      // which build this is: a tab from an older one reloads itself (see game.ts); also used as ?v= on asset URLs
      __BUILD__: JSON.stringify(buildId),
      __ASSET_CDN__: JSON.stringify(cdn),
      __ASSET_HASHES__: JSON.stringify(cdn ? assetHashes(resolve(__dirname, 'public/assets')) : {}),
    },
  };
});
