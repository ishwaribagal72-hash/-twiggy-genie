import crypto from 'crypto';
import type Database from 'better-sqlite3';
import type { NextFunction, Request, Response } from 'express';
import { CITY_COORDS } from '../env.ts';
import type { Diet, UserProfile } from '../types.ts';

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  bearerToken?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function rowToUserProfile(row: Record<string, unknown>): UserProfile {
  let allergens: string[] = [];
  try {
    const parsed = JSON.parse(String(row.allergens_json || '[]'));
    if (Array.isArray(parsed)) allergens = parsed.map((a) => String(a).trim()).filter(Boolean);
  } catch {
    allergens = [];
  }
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    address: String(row.address),
    city: String(row.city),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: String(row.diet) as Diet,
    allergens,
    budget: Number(row.budget),
    is_eval: Boolean(row.is_eval),
    created_at: String(row.created_at),
  };
}

export function createSession(db: Database.Database, userId: string, ttlHours = 72): string {
  const rawToken = `tg_${crypto.randomBytes(32).toString('base64url')}`;
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlHours * 3600 * 1000);

  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
    VALUES (?, ?, ?, ?)
  `).run(tokenHash, userId, now.toISOString(), expiresAt.toISOString());

  return rawToken;
}

export function revokeSession(db: Database.Database, rawToken: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
}

export function getUserByToken(db: Database.Database, rawToken: string): UserProfile | null {
  if (!rawToken || rawToken.length < 16) return null;
  const tokenHash = hashToken(rawToken);
  const row = db.prepare(`
    SELECT u.*, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  if (new Date(String(row.expires_at)).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return rowToUserProfile(row);
}

export function getUserById(db: Database.Database, userId: string): UserProfile | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
  return row ? rowToUserProfile(row) : null;
}

export function registerUser(
  db: Database.Database,
  input: {
    name: string;
    email: string;
    password: string;
    address?: string;
    city?: string;
    diet?: Diet;
    allergens?: string[];
    budget?: number;
    is_eval?: boolean;
  }
): { user: UserProfile; token: string } {
  const email = input.email.trim().toLowerCase();
  const city = input.city && CITY_COORDS[input.city] ? input.city : input.city || 'Bengaluru';
  const cityMeta = CITY_COORDS[city] || CITY_COORDS.Bengaluru;
  const id = `U_${crypto.randomUUID().slice(0, 12)}`;
  const now = new Date().toISOString();
  const normalizedAllergens = Array.from(
    new Set((input.allergens || []).map((a) => a.trim().toLowerCase()).filter(Boolean))
  );

  db.prepare(`
    INSERT INTO users (id, name, email, password_hash, address, city, lat, lng, diet, allergens_json, budget, is_eval, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.name.trim(),
    email,
    hashPassword(input.password),
    (input.address || cityMeta.defaultAddress).trim(),
    city,
    cityMeta.lat,
    cityMeta.lng,
    input.diet || 'veg',
    JSON.stringify(normalizedAllergens),
    Math.max(100, Number(input.budget || 500)),
    input.is_eval ? 1 : 0,
    now
  );

  const user = getUserById(db, id)!;
  const token = createSession(db, id);
  return { user, token };
}

export function createEvalUser(
  db: Database.Database,
  input: { diet: Diet; allergens: string[]; city: string; budget: number }
): { user: UserProfile; token: string } {
  const uniqueSuffix = crypto.randomBytes(6).toString('hex');
  const randomPassword = crypto.randomBytes(24).toString('base64url');
  return registerUser(db, {
    name: `Eval User ${uniqueSuffix}`,
    email: `eval-${uniqueSuffix}@twiggy-eval.local`,
    password: randomPassword,
    city: input.city,
    diet: input.diet,
    allergens: input.allergens,
    budget: input.budget,
    is_eval: true,
  });
}

export function authenticateUser(
  db: Database.Database,
  email: string,
  password: string
): { user: UserProfile; token: string } | null {
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim().toLowerCase()) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;
  if (!verifyPassword(password, String(row.password_hash))) return null;
  const user = rowToUserProfile(row);
  const token = createSession(db, user.id);
  return { user, token };
}

export function updateUserProfile(
  db: Database.Database,
  userId: string,
  updates: {
    name?: string;
    address?: string;
    city?: string;
    diet?: Diet;
    allergens?: string[];
    budget?: number;
  }
): UserProfile {
  const current = getUserById(db, userId);
  if (!current) {
    throw new Error('User not found');
  }
  const city = updates.city ?? current.city;
  const coords = CITY_COORDS[city] || { lat: current.lat, lng: current.lng };
  const allergens =
    updates.allergens !== undefined
      ? Array.from(new Set(updates.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean)))
      : current.allergens;

  db.prepare(`
    UPDATE users
    SET name = ?, address = ?, city = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, budget = ?
    WHERE id = ?
  `).run(
    updates.name?.trim() || current.name,
    updates.address?.trim() || current.address,
    city,
    coords.lat,
    coords.lng,
    updates.diet || current.diet,
    JSON.stringify(allergens),
    updates.budget !== undefined ? Math.max(100, Number(updates.budget)) : current.budget,
    userId
  );

  return getUserById(db, userId)!;
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || typeof auth !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return match ? match[1].trim() : null;
}

export function requireAuth(db: Database.Database) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Provide Authorization: Bearer <token>.' });
      return;
    }
    const user = getUserByToken(db, token);
    if (!user) {
      res.status(401).json({ error: 'Invalid or expired bearer token.' });
      return;
    }
    req.user = user;
    req.bearerToken = token;
    next();
  };
}
