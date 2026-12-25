import express from 'express';
import path from 'path';
import fs from 'fs';
import { app } from './server/app.ts';

const PORT = Number(process.env.PORT ?? 3000);

// =========================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC DIST
// =========================================================================
async function start() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      plugins: [
        {
          name: 'disable-vite-hmr-websocket',
          configureServer(server) {
            server.middlewares.use(async (req, res, next) => {
              const pathname = req.url?.split('?')[0];
              if (pathname !== '/@vite/client') return next();
              try {
                const mod = await server.transformRequest('/@vite/client');
                if (!mod) return next();
                const patched = mod.code
                  .replace(
                    'console.debug("[vite] connecting...");',
                    '/* HMR WebSocket disabled */'
                  )
                  .replace(
                    'transport.connect(createHMRHandler(handleMessage));',
                    '/* HMR transport.connect disabled (ws: false) */'
                  );
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
                res.setHeader('Cache-Control', 'no-cache');
                res.end(patched);
              } catch {
                next();
              }
            });
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Twiggy Genie listening on http://localhost:${PORT}`);
    console.log(`MCP Streamable HTTP endpoint: http://localhost:${PORT}/mcp`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
