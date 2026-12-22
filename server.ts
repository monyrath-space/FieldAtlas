import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ALLOWED_MAPS_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'google.com',
  'www.google.com',
  'maps.google.com',
  'www.maps.google.com',
]);

function isAllowedGoogleMapsUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_MAPS_HOSTS.has(host)) {
      return null;
    }
    // For goo.gl, restrict strictly to /maps paths
    if (host === 'goo.gl' && !parsed.pathname.startsWith('/maps')) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractMyMapsId(rawUrl: string): string | null {
  const parsed = isAllowedGoogleMapsUrl(rawUrl);
  if (!parsed) return null;
  if (!parsed.pathname.includes('/maps/d/')) return null;
  const mid = parsed.searchParams.get('mid');
  if (mid && /^[a-zA-Z0-9_-]{8,80}$/.test(mid)) {
    return mid;
  }
  return null;
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Expand short Google Maps URLs (with strict allowlist & manual redirect hops to prevent SSRF)
  app.post('/api/expand-url', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const initial = isAllowedGoogleMapsUrl(rawUrl);
    if (!initial) {
      res.status(400).json({
        error: 'Only valid Google Maps URLs (maps.app.goo.gl, goo.gl/maps, google.com/maps) are supported.',
      });
      return;
    }

    try {
      let currentUrl = initial.toString();
      let hops = 0;
      const maxHops = 5;

      while (hops < maxHops) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 7000);
        try {
          const response = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: {
              'User-Agent': 'FieldAtlas/1.0 (+GIS coordinate extractor)',
              Accept: 'text/html,*/*',
            },
          });

          const locationHeader = response.headers.get('location');
          if (response.status >= 300 && response.status < 400 && locationHeader) {
            const nextUrl = new URL(locationHeader, currentUrl).toString();
            const safeNext = isAllowedGoogleMapsUrl(nextUrl);
            if (!safeNext) {
              res.json({ expandedUrl: nextUrl, warning: 'Redirect left Google Maps domain; stopped for safety.' });
              return;
            }
            currentUrl = safeNext.toString();
            hops += 1;
            continue;
          }

          res.json({ expandedUrl: currentUrl, hops });
          return;
        } finally {
          clearTimeout(timeout);
        }
      }

      res.json({ expandedUrl: currentUrl, hops, warning: 'Reached redirect limit.' });
    } catch {
      res.status(502).json({
        error: 'Could not expand the short link right now. Open it in your browser and paste the full Google Maps URL or raw coordinates instead.',
      });
    }
  });

  // Fetch public Google My Maps KML export safely
  app.post('/api/fetch-mymaps-kml', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const mid = extractMyMapsId(rawUrl);
    if (!mid) {
      res.status(400).json({
        error: 'Could not find a valid Google My Maps ID (mid=...) in that URL.',
      });
      return;
    }

    const kmlUrl = `https://www.google.com/maps/d/u/0/kml?mid=${encodeURIComponent(mid)}&forcekml=1`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const response = await fetch(kmlUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'FieldAtlas/1.0 (+public KML reader)',
        },
      });

      if (!response.ok) {
        res.status(422).json({
          error: 'This Google My Maps link is private or blocked from direct import. In Google My Maps, open the menu -> Export to KML/KMZ and upload the file here.',
        });
        return;
      }

      const contentType = response.headers.get('content-type') || '';
      const text = await response.text();
      if (!text.includes('<kml') && !text.includes('<Placemark')) {
        res.status(422).json({
          error: 'Google returned a sign-in or non-KML page. Please make sure the map is public, or export it as KML from Google My Maps and upload the file.',
          contentType,
        });
        return;
      }

      if (text.length > 5_000_000) {
        res.status(413).json({
          error: 'The remote KML file is larger than 5 MB. Export and split it before importing.',
        });
        return;
      }

      res.json({ kml: text, mid });
    } catch {
      res.status(502).json({
        error: 'Could not fetch this Google My Maps link. Please export the map as KML from Google My Maps and upload it here.',
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      plugins: [
        {
          name: 'disable-hmr-client-ws',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('/vite/dist/client/client.mjs') || id.endsWith('/@vite/client')) {
              return {
                code: code
                  .replace(
                    'await wsTransport.connect(handlers);',
                    'return; /* HMR WebSocket disabled in this environment */',
                  )
                  .replace(
                    'wsTransport.send(data);',
                    'return; /* HMR WebSocket disabled in this environment */',
                  ),
                map: null,
              };
            }
            return null;
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FieldAtlas server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start FieldAtlas server:', err);
  process.exit(1);
});
