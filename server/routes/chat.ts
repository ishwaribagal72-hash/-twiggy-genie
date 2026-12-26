import type Database from 'better-sqlite3';
import { Router } from 'express';
import { z } from 'zod';
import { type AuthenticatedRequest, requireAuth } from '../services/auth.ts';
import { runGenieAgent } from '../services/agent.ts';

const ChatSchema = z.object({
  message: z.string().min(1).max(1500),
});

export function createChatRouter(db: Database.Database): Router {
  const router = Router();
  const auth = requireAuth(db);

  router.get('/chat/history', auth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare('SELECT id, role, content, tool_traces_json, payload_json, created_at FROM chat_messages WHERE user_id = ? ORDER BY id ASC LIMIT 100')
      .all(req.user!.id) as Array<Record<string, unknown>>;

    const messages = rows.map((r) => ({
      id: Number(r.id),
      role: String(r.role) as 'user' | 'assistant',
      content: String(r.content),
      toolTraces: JSON.parse(String(r.tool_traces_json || '[]')),
      payload: r.payload_json ? JSON.parse(String(r.payload_json)) : {},
      created_at: String(r.created_at),
    }));
    res.json({ messages });
  });

  router.delete('/chat/history', auth, (req: AuthenticatedRequest, res) => {
    db.prepare('DELETE FROM chat_messages WHERE user_id = ?').run(req.user!.id);
    res.json({ ok: true });
  });

  router.post('/chat', auth, async (req: AuthenticatedRequest, res) => {
    const parsed = ChatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Message is required (1–1500 characters).' });
      return;
    }

    const user = req.user!;
    const message = parsed.data.message.trim();
    const wantsStream = req.headers.accept?.includes('text/event-stream') || req.query.stream === 'true';

    const priorRows = db
      .prepare('SELECT role, content FROM chat_messages WHERE user_id = ? ORDER BY id DESC LIMIT 10')
      .all(user.id) as Array<{ role: 'user' | 'assistant'; content: string }>;
    const history = priorRows.reverse();

    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO chat_messages (user_id, role, content, tool_traces_json, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(user.id, 'user', message, '[]', null, now);

    if (wantsStream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const writeEvent = (event: string, data: unknown) => {
        if (!res.writableEnded) {
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        }
      };

      try {
        const result = await runGenieAgent(db, user, message, history, (evt) => {
          writeEvent(evt.type, evt.data);
        });

        db.prepare(
          'INSERT INTO chat_messages (user_id, role, content, tool_traces_json, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(
          user.id,
          'assistant',
          result.reply,
          JSON.stringify(result.toolTraces),
          JSON.stringify(result.payload),
          new Date().toISOString()
        );

        writeEvent('done', {
          reply: result.reply,
          toolTraces: result.toolTraces,
          payload: result.payload,
          latencyMs: result.latencyMs,
          toolCallCount: result.toolCallCount,
        });
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Genie agent failed to respond.';
        writeEvent('error', { error: errorMsg });
      } finally {
        if (!res.writableEnded) res.end();
      }
      return;
    }

    try {
      const result = await runGenieAgent(db, user, message, history);
      db.prepare(
        'INSERT INTO chat_messages (user_id, role, content, tool_traces_json, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(
        user.id,
        'assistant',
        result.reply,
        JSON.stringify(result.toolTraces),
        JSON.stringify(result.payload),
        new Date().toISOString()
      );
      res.json(result);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Genie agent failed to respond.';
      res.status(502).json({ error: errorMsg });
    }
  });

  return router;
}
