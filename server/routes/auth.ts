import type Database from 'better-sqlite3';
import { Router } from 'express';
import { z } from 'zod';
import { DietSchema } from '../types.ts';
import {
  type AuthenticatedRequest,
  authenticateUser,
  createEvalUser,
  extractBearerToken,
  registerUser,
  requireAuth,
  revokeSession,
  updateUserProfile,
} from '../services/auth.ts';
import { getPreferenceMemory } from '../services/commerce.ts';

const RegisterSchema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email().max(160),
  password: z.string().min(6).max(128),
  address: z.string().max(300).optional(),
  city: z.string().min(1).max(80).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string().max(60)).optional(),
  budget: z.number().min(100).max(50000).optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const EvalTokenSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string().max(60)).default([]),
  city: z.string().min(1).max(80),
  budget: z.number().positive().max(100000),
});

const ProfileUpdateSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  address: z.string().min(4).max(300).optional(),
  city: z.string().min(1).max(80).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string().max(60)).optional(),
  budget: z.number().min(100).max(100000).optional(),
});

export function createAuthRouter(db: Database.Database): Router {
  const router = Router();
  const auth = requireAuth(db);

  router.post('/auth/register', (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid registration details', details: parsed.error.flatten() });
      return;
    }
    try {
      const { user, token } = registerUser(db, parsed.data);
      res.status(201).json({ user, token });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Registration failed';
      if (message.includes('UNIQUE constraint')) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      res.status(400).json({ error: message });
    }
  });

  router.post('/auth/login', (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid email or password format.' });
      return;
    }
    const result = authenticateUser(db, parsed.data.email, parsed.data.password);
    if (!result) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    res.json(result);
  });

  router.post('/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      revokeSession(db, token);
    }
    res.json({ ok: true });
  });

  // Mandatory M1 Evaluation Token endpoint
  router.post('/eval/token', (req, res) => {
    const parsed = EvalTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid eval token request. Required: diet (veg|jain|eggetarian|nonveg), allergens[], city, budget.',
        details: parsed.error.flatten(),
      });
      return;
    }
    const { token, user } = createEvalUser(db, parsed.data);
    res.status(201).json({ token, user });
  });

  router.get('/profile', auth, (req: AuthenticatedRequest, res) => {
    const memory = getPreferenceMemory(db, req.user!.id);
    res.json({ user: req.user, memory });
  });

  router.put('/profile', auth, (req: AuthenticatedRequest, res) => {
    const parsed = ProfileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update', details: parsed.error.flatten() });
      return;
    }
    const updated = updateUserProfile(db, req.user!.id, parsed.data);
    res.json({ user: updated });
  });

  return router;
}
