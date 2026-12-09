import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
// @ts-expect-error (a plain .mjs shared with scripts/upload-assets.mjs)
import { assetHashes, basisKey } from '../scripts/assetHashes.mjs';
// @ts-expect-error (likewise)
import { largestPictures, PHONE_CAPS, trimGlb } from '../scripts/phoneModels.mjs';
import { defineConfig, type Plugin } from 'vite';

/**
 * Local dev only: a file saved no longer reloads the game (asked: you lost your place, flown out to look at something,
 * on every edit). The cliff temple's two files swap their buildings in live (cliffTemple.ts hotSwap); anything else
 * waits for a reload, which puts you back where you stood (game.ts, ui/resume.ts). TEMPLE_HMR=1 npm run dev for Vite's
 * usual reload on every save.
 */
const LIVE = /\/src\/world\/cliffTemple(Dzong)?\.ts$/;
function noAutoReload(): Plugin {
  return { name: 'no-auto-reload', apply: 'serve', handleHotUpdate: (c) => (process.env.TEMPLE_HMR || LIVE.test(c.file) ? undefined : []) };
}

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

/** The phone copies of the models (scripts/phoneModels.mjs), made as they're asked for: on the CDN only, otherwise. */
function phoneModels(): Plugin {
  const made = new Map<string, Buffer | null>();
  return {
    name: 'phone-models',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/assets\/models\/([^/?]+)\.p(\d+)\.glb(\?|$)/.exec(req.url ?? '');
        if (!m || !PHONE_CAPS.includes(Number(m[2]))) return next();
        const key = `${m[1]}.p${m[2]}`;
        if (!made.has(key)) {
          try { made.set(key, trimGlb(readFileSync(resolve(__dirname, 'public/assets/models', `${m[1]}.glb`)), Number(m[2]))); } catch { made.set(key, null); }
        }
        const body = made.get(key);
        if (!body) return (res.statusCode = 404), res.end();
        res.setHeader('content-type', 'model/gltf-binary');
        res.end(body);
      });
    },
  };
}

/** Dev only: a mock page's choices kept on this computer (client/public/mock/<name>/saved.json), so what's picked
 * in it can be built from. Not in a build (configureServer runs only for the dev server). */
function mockSave(): Plugin {
  return {
    name: 'mock-save',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/__mock\/save\/([a-z0-9-]+)$/.exec(req.url ?? '');
        if (!m || req.method !== 'POST') return next();
        const dir = resolve(__dirname, 'public/mock', m[1]);
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          try {
            JSON.parse(body);
            mkdirSync(dir, { recursive: true });
            writeFileSync(resolve(dir, 'saved.json'), body);
            res.statusCode = 204;
          } catch { res.statusCode = 400; }
          res.end();
        });
      });
    },
  };
}

/** The page's own preloads (index.html) pointed at the links the game will ask for: the CDN's, by fingerprint (see
 * content/manifest.ts assetUrl). Left at our own server's, each picture came twice on the live site. */
function cdnPreloads(cdn: string, hashes: Record<string, string>): Plugin {
  return {
    name: 'cdn-preloads',
    transformIndexHtml(html) {
      if (!cdn) return html;
      return html.replace(/(<link rel="preload"[^>]*href=")\/assets\/([^"?]+)"/g, (all, head: string, key: string) => (hashes[key] ? `${head}${cdn}/${hashes[key]}/${key}"` : all));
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
  const hashes: Record<string, string> = cdn ? assetHashes(resolve(__dirname, 'public/assets')) : {};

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
    plugins: [emitBuildId(buildId), cdnPreloads(cdn, hashes), phoneModels(), mockSave(), noAutoReload()],
    // On Render the build knows its repo and commit: the big files (statue models, chants) are then fetched from jsDelivr,
    // the free CDN for public GitHub repos, pinned to this very commit, instead of using up the server's bandwidth.
    // Elsewhere (npm run dev) it's empty and everything comes from our own server.
    define: {
      // which build this is: a tab from an older one reloads itself (see game.ts); also used as ?v= on asset URLs
      __BUILD__: JSON.stringify(buildId),
      __ASSET_CDN__: JSON.stringify(cdn),
      __ASSET_HASHES__: JSON.stringify(hashes),
      // the image transcoder's folder on the CDN (scripts/assetHashes.mjs basisKey), or '' for our own server's /basis/
      __BASIS_CDN__: JSON.stringify(cdn ? `${cdn}/${basisKey(resolve(__dirname, 'public'))}/` : ''),
      // the models with a phone copy (scripts/phoneModels.mjs): each one's largest picture
      __PHONE_MODELS__: JSON.stringify(largestPictures(resolve(__dirname, 'public/assets'))),
    },
  };
});
