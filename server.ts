import cors from 'cors';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { config } from './server/env.ts';
import { importDatasetFromDir } from './server/db/importer.ts';
import { initSchema } from './server/db/schema.ts';
import { getDb } from './server/db/sqlite.ts';
import { createMcpHttpHandler } from './server/mcp/server.ts';
import { createAuthRouter } from './server/routes/auth.ts';
import { createChatRouter } from './server/routes/chat.ts';
import { createCommerceRouter } from './server/routes/commerce.ts';
import { startOrderSimulator } from './server/services/orderSimulator.ts';

async function startServer() {
  const db = getDb();
  initSchema(db);

  // Import the 120 restaurants, 3,000 dishes, and 40 intents if not yet populated
  try {
    const summary = importDatasetFromDir(db, config.dataDir, false);
    console.log(
      `[Twiggy Genie DB] Ready — ${summary.restaurantsImported} restaurants, ${summary.dishesImported} dishes, ${summary.intentsImported} intents.`
    );
  } catch (err) {
    console.warn('[Twiggy Genie DB] Dataset import skipped:', err instanceof Error ? err.message : err);
  }

  startOrderSimulator(db);

  const app = express();
  app.set('trust proxy', 1);

  // CORS — avoid wildcard origin with credentials
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (config.corsOrigins.length === 0) return callback(null, origin);
        if (config.corsOrigins.includes(origin)) return callback(null, origin);
        return callback(null, false);
      },
      credentials: false,
      allowedHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'Accept'],
      exposedHeaders: ['Mcp-Session-Id'],
    })
  );

  app.use(express.json({ limit: '2mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'twiggy-genie' });
  });

  // REST API routes
  app.use('/api', createAuthRouter(db));
  app.use('/api', createCommerceRouter(db));
  app.use('/api', createChatRouter(db));

  // Real remote MCP server over Streamable HTTP
  const mcpHandler = createMcpHttpHandler(db);
  app.all('/mcp', (req, res) => {
    mcpHandler(req, res).catch((err) => {
      if (!res.headersSent) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'MCP error' });
      }
    });
  });

  // Vite dev middleware in development; static dist serving in production
  const distPath = path.resolve(process.cwd(), 'dist');
  const isProd = config.nodeEnv === 'production' && fs.existsSync(distPath);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/mcp')) {
        return next();
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`[Twiggy Genie] Server listening on http://0.0.0.0:${config.port} (MCP at /mcp)`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Twiggy Genie server:', err);
  process.exit(1);
});
