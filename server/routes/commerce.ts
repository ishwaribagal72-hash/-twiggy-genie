import type Database from 'better-sqlite3';
import { Router } from 'express';
import { z } from 'zod';
import { SUPPORTED_CITIES } from '../env.ts';
import { SpiceLevelSchema } from '../types.ts';
import { type AuthenticatedRequest, requireAuth } from '../services/auth.ts';
import {
  CommerceError,
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  getPopularDishes,
  getRestaurantDetails,
  listUserOrders,
  placeOrder,
  previewOrder,
  removeCartItem,
  searchRestaurants,
  trackOrder,
  updateCartItemQuantity,
  viewCart,
} from '../services/commerce.ts';
import { advanceOrderStatusOnce } from '../services/orderSimulator.ts';

function handleCommerceError(res: import('express').Response, err: unknown) {
  if (err instanceof CommerceError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      suggestions: err.suggestions,
    });
    return;
  }
  const message = err instanceof Error ? err.message : 'Unexpected server error';
  res.status(500).json({ error: message });
}

export function createCommerceRouter(db: Database.Database): Router {
  const router = Router();
  const auth = requireAuth(db);

  // Public metadata endpoints
  router.get('/meta', (_req, res) => {
    const restCount = (db.prepare('SELECT COUNT(*) AS count FROM restaurants').get() as { count: number }).count;
    const dishCount = (db.prepare('SELECT COUNT(*) AS count FROM dishes').get() as { count: number }).count;
    const intentCount = (db.prepare('SELECT COUNT(*) AS count FROM intents').get() as { count: number }).count;
    const cuisines = (
      db.prepare('SELECT DISTINCT cuisine FROM restaurants ORDER BY cuisine ASC').all() as Array<{ cuisine: string }>
    ).map((r) => r.cuisine);
    res.json({
      cities: SUPPORTED_CITIES,
      cuisines,
      counts: { restaurants: restCount, dishes: dishCount, intents: intentCount },
    });
  });

  // Protected commerce endpoints
  router.get('/restaurants', auth, (req: AuthenticatedRequest, res) => {
    try {
      const results = searchRestaurants(db, req.user!, {
        city: typeof req.query.city === 'string' && req.query.city ? req.query.city : undefined,
        cuisine: typeof req.query.cuisine === 'string' && req.query.cuisine ? req.query.cuisine : undefined,
        query: typeof req.query.q === 'string' && req.query.q ? req.query.q : undefined,
        veg_only: req.query.veg_only === 'true',
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
        min_rating: req.query.min_rating ? Number(req.query.min_rating) : undefined,
        max_eta_minutes: req.query.max_eta ? Number(req.query.max_eta) : undefined,
        open_only: req.query.open_only === 'true',
        limit: req.query.limit ? Number(req.query.limit) : 40,
      });
      res.json({ restaurants: results });
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  router.get('/restaurants/:id', auth, (req: AuthenticatedRequest, res) => {
    const details = getRestaurantDetails(db, req.user!, String(req.params.id));
    if (!details) {
      res.status(404).json({ error: 'Restaurant not found.' });
      return;
    }
    res.json({ restaurant: details });
  });

  router.get('/restaurants/:id/menu', auth, (req: AuthenticatedRequest, res) => {
    try {
      const spiceParse =
        typeof req.query.spice_level === 'string' && req.query.spice_level
          ? SpiceLevelSchema.safeParse(req.query.spice_level)
          : null;
      const menu = getMenu(db, req.user!, String(req.params.id), {
        safe_only: req.query.safe_only === 'true',
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
        spice_level: spiceParse?.success ? spiceParse.data : undefined,
        search: typeof req.query.q === 'string' && req.query.q ? req.query.q : undefined,
      });
      res.json(menu);
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  router.get('/dishes/popular', auth, (req: AuthenticatedRequest, res) => {
    const city = typeof req.query.city === 'string' && req.query.city ? req.query.city : req.user!.city;
    const dishes = getPopularDishes(db, req.user!, city, 8);
    res.json({ dishes });
  });

  // Cart endpoints
  router.get('/cart', auth, (req: AuthenticatedRequest, res) => {
    res.json({ cart: viewCart(db, req.user!) });
  });

  router.post('/cart', auth, (req: AuthenticatedRequest, res) => {
    // Explicit cart initialization / retrieval endpoint
    res.json({ cart: viewCart(db, req.user!) });
  });

  router.post('/cart/items', auth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      dish_id: z.string().min(1),
      quantity: z.number().int().min(1).max(50).default(1),
      replace_different_restaurant: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid cart item payload', details: parsed.error.flatten() });
      return;
    }
    try {
      const cart = addToCart(db, req.user!, parsed.data.dish_id, parsed.data.quantity, {
        replace_different_restaurant: parsed.data.replace_different_restaurant,
      });
      res.status(201).json({ cart });
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  router.patch('/cart/items/:dishId', auth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ quantity: z.number().int().min(0).max(50) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid quantity value.' });
      return;
    }
    try {
      const cart = updateCartItemQuantity(db, req.user!, String(req.params.dishId), parsed.data.quantity);
      res.json({ cart });
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  router.delete('/cart/items/:dishId', auth, (req: AuthenticatedRequest, res) => {
    try {
      const cart = removeCartItem(db, req.user!, String(req.params.dishId));
      res.json({ cart });
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  router.delete('/cart', auth, (req: AuthenticatedRequest, res) => {
    res.json({ cart: clearCart(db, req.user!) });
  });

  // Order endpoints
  router.post('/orders/preview', auth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({ high_value_approved: z.boolean().optional() });
    const parsed = schema.safeParse(req.body || {});
    try {
      const preview = previewOrder(db, req.user!, {
        high_value_approved: parsed.success ? parsed.data.high_value_approved : false,
      });
      res.json(preview);
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  router.post('/orders', auth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      confirmation_id: z.string().min(1),
      high_value_approved: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'A valid confirmation_id is required to place an order.' });
      return;
    }
    try {
      const order = placeOrder(db, req.user!, parsed.data.confirmation_id, {
        high_value_approved: parsed.data.high_value_approved,
      });
      res.status(201).json({ order });
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  router.get('/orders', auth, (req: AuthenticatedRequest, res) => {
    res.json({ orders: listUserOrders(db, req.user!) });
  });

  router.get('/orders/:id', auth, (req: AuthenticatedRequest, res) => {
    try {
      res.json({ order: trackOrder(db, req.user!, String(req.params.id)) });
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  router.post('/orders/:id/advance', auth, (req: AuthenticatedRequest, res) => {
    try {
      const existing = trackOrder(db, req.user!, String(req.params.id));
      advanceOrderStatusOnce(db, existing.id);
      res.json({ order: trackOrder(db, req.user!, existing.id) });
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  router.post('/orders/:id/cancel', auth, (req: AuthenticatedRequest, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    try {
      const order = cancelOrder(db, req.user!, String(req.params.id), reason);
      res.json({ order });
    } catch (err) {
      handleCommerceError(res, err);
    }
  });

  return router;
}
