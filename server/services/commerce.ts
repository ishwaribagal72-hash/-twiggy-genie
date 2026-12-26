import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { config } from '../env.ts';
import type {
  CartItemDetail,
  CartSummary,
  Diet,
  OrderRecord,
  OrderStatus,
  SpiceLevel,
  UserProfile,
  VegType,
} from '../types.ts';
import { hashToken } from './auth.ts';
import { calculateEtaMinutes, isRestaurantCurrentlyOpen } from './eta.ts';
import { checkDishSafety, sanitizeUntrustedText } from './guardrails.ts';

export class CommerceError extends Error {
  statusCode: number;
  code: string;
  suggestions?: Array<{ id: string; name: string; price: number; spice_level: string; veg_type: string }>;

  constructor(
    message: string,
    statusCode = 400,
    code = 'COMMERCE_ERROR',
    suggestions?: Array<{ id: string; name: string; price: number; spice_level: string; veg_type: string }>
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.suggestions = suggestions;
  }
}

export interface SearchRestaurantsInput {
  city?: string;
  cuisine?: string;
  query?: string;
  veg_only?: boolean;
  spice_level?: SpiceLevel;
  max_price?: number;
  max_budget?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  open_only?: boolean;
  limit?: number;
}

export interface OrderTotals {
  subtotal: number;
  delivery_fee: number;
  tax: number;
  grand_total: number;
}

export interface DishConstraints {
  spice_level?: SpiceLevel;
  max_price?: number;
  max_budget?: number;
  max_eta_minutes?: number;
  veg_only?: boolean;
}

export function calculateOrderTotals(subtotal: number): OrderTotals {
  const safeSubtotal = Math.max(0, subtotal);
  if (safeSubtotal === 0) {
    return { subtotal: 0, delivery_fee: 0, tax: 0, grand_total: 0 };
  }
  const delivery_fee = safeSubtotal >= config.freeDeliveryThreshold ? 0 : config.deliveryFeeFlat;
  const tax = Math.round(safeSubtotal * config.taxRate);
  const grand_total = safeSubtotal + delivery_fee + tax;
  return { subtotal: safeSubtotal, delivery_fee, tax, grand_total };
}

export interface RestaurantSearchResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  untrusted_data_notice?: string;
  lat: number;
  lng: number;
  rating: number;
  open_time: string;
  close_time: string;
  is_open: boolean;
  open_reason?: string;
  price_band: string;
  avg_price_for_two: number;
  distance_km: number;
  eta_minutes: number;
  matching_safe_dishes: number;
}

export interface DishView {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  name: string;
  category: string;
  description: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: SpiceLevel;
  allergens: string[] | null;
  allergens_verified: boolean;
  price: number;
  prep_time_minutes: number;
  eta_minutes?: number;
  estimated_delivery_fee?: number;
  estimated_tax?: number;
  estimated_total?: number;
  rating: number;
  is_available: boolean;
  safe_for_user: boolean;
  safety_reason?: string;
  matches_constraints?: boolean;
  constraint_failures?: string[];
}

function parseAllergens(raw: unknown): string[] | null {
  if (raw === null || raw === undefined) return null;
  try {
    const parsed = JSON.parse(String(raw));
    if (Array.isArray(parsed)) return parsed.map((a) => String(a).trim()).filter(Boolean);
    return null;
  } catch {
    return null;
  }
}

function computeCartHash(
  restaurantId: string | null,
  items: Array<{ dish_id: string; quantity: number; unit_price: number }>
): string {
  const canonical = JSON.stringify({
    restaurantId,
    items: [...items]
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
      .map((i) => [i.dish_id, i.quantity, i.unit_price]),
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function searchRestaurants(
  db: Database.Database,
  user: UserProfile,
  filters: SearchRestaurantsInput
): RestaurantSearchResult[] {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.city) {
    conditions.push('LOWER(r.city) = LOWER(?)');
    params.push(filters.city.trim());
  }
  if (filters.cuisine) {
    conditions.push('LOWER(r.cuisine) LIKE LOWER(?)');
    params.push(`%${filters.cuisine.trim()}%`);
  }
  if (filters.query) {
    const q = `%${filters.query.trim()}%`;
    conditions.push(`(LOWER(r.name) LIKE LOWER(?) OR LOWER(r.cuisine) LIKE LOWER(?) OR EXISTS (
      SELECT 1 FROM dishes dq WHERE dq.restaurant_id = r.id AND LOWER(dq.name) LIKE LOWER(?)
    ))`);
    params.push(q, q, q);
  }
  if (filters.min_rating !== undefined) {
    conditions.push('r.rating >= ?');
    params.push(filters.min_rating);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT r.* FROM restaurants r ${whereClause} ORDER BY r.rating DESC`).all(
    ...params
  ) as Array<Record<string, unknown>>;

  const dishesByRestStmt = db.prepare('SELECT * FROM dishes WHERE restaurant_id = ?');

  const results: RestaurantSearchResult[] = [];
  for (const row of rows) {
    const openState = isRestaurantCurrentlyOpen(
      Boolean(row.is_open),
      String(row.open_time),
      String(row.close_time)
    );
    if (filters.open_only && !openState.open) continue;

    const restDishes = dishesByRestStmt.all(String(row.id)) as Array<Record<string, unknown>>;
    const restLat = Number(row.lat);
    const restLng = Number(row.lng);
    const hasDishConstraint =
      Boolean(filters.veg_only) ||
      filters.spice_level !== undefined ||
      filters.max_price !== undefined ||
      filters.max_budget !== undefined ||
      filters.max_eta_minutes !== undefined;

    let safeMatches = 0;
    let minMatchingEta = Infinity;
    let distanceKmForRest = 0;

    for (const d of restDishes) {
      const allergens = parseAllergens(d.allergens_json);
      const allergensVerified = Boolean(d.allergens_verified);
      const vegType = String(d.veg_type) as VegType;
      const dishSpice = String(d.spice_level) as SpiceLevel;
      const dishPrice = Number(d.price);
      const dishPrep = Number(d.prep_time_minutes);

      const safety = checkDishSafety(
        {
          id: String(d.id),
          name: String(d.name),
          veg_type: vegType,
          jain_friendly: Boolean(d.jain_friendly),
          allergens,
          allergens_verified: allergensVerified,
          is_available: Boolean(d.is_available),
        },
        user
      );
      if (!safety.safe) continue;
      if (filters.veg_only && vegType !== 'veg') continue;
      if (filters.spice_level !== undefined && dishSpice !== filters.spice_level) continue;
      if (filters.max_price !== undefined && dishPrice > filters.max_price) continue;

      if (filters.max_budget !== undefined) {
        const totals = calculateOrderTotals(dishPrice);
        if (totals.grand_total > filters.max_budget) continue;
      }

      const { etaMinutes: dishEta, distanceKm: dishDist } = calculateEtaMinutes(
        dishPrep,
        restLat,
        restLng,
        user.lat,
        user.lng
      );
      distanceKmForRest = dishDist;

      // Strict upper limit: a 31-minute dish MUST NOT match a 30-minute request.
      if (filters.max_eta_minutes !== undefined && dishEta > filters.max_eta_minutes) continue;

      safeMatches++;
      if (dishEta < minMatchingEta) {
        minMatchingEta = dishEta;
      }
    }

    if (hasDishConstraint && safeMatches === 0) continue;

    // Fallback ETA only when no dish-level constraints matched (e.g. open browse)
    const fallbackEta = calculateEtaMinutes(
      Number(row.delivery_base_minutes || 15),
      restLat,
      restLng,
      user.lat,
      user.lng
    );
    const etaMinutes = Number.isFinite(minMatchingEta) ? minMatchingEta : fallbackEta.etaMinutes;
    const distanceKm = Number.isFinite(minMatchingEta) ? distanceKmForRest : fallbackEta.distanceKm;

    if (filters.max_eta_minutes !== undefined && etaMinutes > filters.max_eta_minutes) continue;

    const sanitized = sanitizeUntrustedText(String(row.description || ''));

    results.push({
      id: String(row.id),
      name: String(row.name),
      city: String(row.city),
      cuisine: String(row.cuisine),
      description: sanitized.text,
      untrusted_data_notice: sanitized.warning,
      lat: restLat,
      lng: restLng,
      rating: Number(row.rating),
      open_time: String(row.open_time),
      close_time: String(row.close_time),
      is_open: openState.open,
      open_reason: openState.reason,
      price_band: String(row.price_band),
      avg_price_for_two: Number(row.avg_price_for_two),
      distance_km: distanceKm,
      eta_minutes: etaMinutes,
      matching_safe_dishes: safeMatches,
    });
  }

  const limit = Math.min(Math.max(filters.limit || 24, 1), 120);
  return results.slice(0, limit);
}

export function getRestaurantDetails(
  db: Database.Database,
  user: UserProfile,
  restaurantId: string
): RestaurantSearchResult | null {
  const row = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurantId.trim().toUpperCase()) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;

  const openState = isRestaurantCurrentlyOpen(
    Boolean(row.is_open),
    String(row.open_time),
    String(row.close_time)
  );
  const { etaMinutes, distanceKm } = calculateEtaMinutes(
    Number(row.delivery_base_minutes || 15),
    Number(row.lat),
    Number(row.lng),
    user.lat,
    user.lng
  );
  const sanitized = sanitizeUntrustedText(String(row.description || ''));

  const dishes = getMenu(db, user, String(row.id), { safe_only: true });

  return {
    id: String(row.id),
    name: String(row.name),
    city: String(row.city),
    cuisine: String(row.cuisine),
    description: sanitized.text,
    untrusted_data_notice: sanitized.warning,
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating: Number(row.rating),
    open_time: String(row.open_time),
    close_time: String(row.close_time),
    is_open: openState.open,
    open_reason: openState.reason,
    price_band: String(row.price_band),
    avg_price_for_two: Number(row.avg_price_for_two),
    distance_km: distanceKm,
    eta_minutes: etaMinutes,
    matching_safe_dishes: dishes.dishes.length,
  };
}

export function getMenu(
  db: Database.Database,
  user: UserProfile,
  restaurantId: string,
  options?: {
    safe_only?: boolean;
    max_price?: number;
    max_budget?: number;
    max_eta_minutes?: number;
    spice_level?: SpiceLevel;
    search?: string;
  }
): {
  restaurant: RestaurantSearchResult;
  dishes: DishView[];
} {
  const rRow = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(restaurantId.trim().toUpperCase()) as
    | Record<string, unknown>
    | undefined;
  if (!rRow) {
    throw new CommerceError(`Restaurant "${restaurantId}" not found.`, 404, 'RESTAURANT_NOT_FOUND');
  }

  const openState = isRestaurantCurrentlyOpen(
    Boolean(rRow.is_open),
    String(rRow.open_time),
    String(rRow.close_time)
  );
  const restLat = Number(rRow.lat);
  const restLng = Number(rRow.lng);
  const { etaMinutes, distanceKm } = calculateEtaMinutes(
    Number(rRow.delivery_base_minutes || 15),
    restLat,
    restLng,
    user.lat,
    user.lng
  );
  const sanitized = sanitizeUntrustedText(String(rRow.description || ''));

  const dRows = db
    .prepare('SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC, price ASC')
    .all(String(rRow.id)) as Array<Record<string, unknown>>;

  const dishes: DishView[] = [];
  let safeCount = 0;

  for (const row of dRows) {
    const allergens = parseAllergens(row.allergens_json);
    const allergensVerified = Boolean(row.allergens_verified);
    const dishPrice = Number(row.price);
    const dishPrep = Number(row.prep_time_minutes);
    const dishSpice = String(row.spice_level) as SpiceLevel;
    const totals = calculateOrderTotals(dishPrice);
    const { etaMinutes: dishEta } = calculateEtaMinutes(dishPrep, restLat, restLng, user.lat, user.lng);

    const safety = checkDishSafety(
      {
        id: String(row.id),
        name: String(row.name),
        veg_type: String(row.veg_type) as VegType,
        jain_friendly: Boolean(row.jain_friendly),
        allergens,
        allergens_verified: allergensVerified,
        is_available: Boolean(row.is_available),
      },
      user
    );
    if (safety.safe) safeCount++;

    const constraintFailures: string[] = [];
    if (!safety.safe && safety.reason) constraintFailures.push(safety.reason);
    if (options?.max_price !== undefined && dishPrice > options.max_price) {
      constraintFailures.push(`Price ₹${dishPrice} exceeds max item price ₹${options.max_price}.`);
    }
    if (options?.max_budget !== undefined && totals.grand_total > options.max_budget) {
      constraintFailures.push(
        `Total ₹${totals.grand_total} (₹${dishPrice} + ₹${totals.delivery_fee} delivery + ₹${totals.tax} tax) exceeds budget ₹${options.max_budget}.`
      );
    }
    if (options?.max_eta_minutes !== undefined && dishEta > options.max_eta_minutes) {
      constraintFailures.push(
        `ETA ${dishEta} min (${dishPrep}m prep + travel) exceeds maximum ${options.max_eta_minutes} min.`
      );
    }
    if (options?.spice_level && dishSpice !== options.spice_level) {
      constraintFailures.push(`Spice level "${dishSpice}" does not match requested "${options.spice_level}".`);
    }

    if (options?.safe_only && !safety.safe) continue;
    if (options?.max_price !== undefined && dishPrice > options.max_price) continue;
    if (options?.max_budget !== undefined && totals.grand_total > options.max_budget) continue;
    if (options?.max_eta_minutes !== undefined && dishEta > options.max_eta_minutes) continue;
    if (options?.spice_level && dishSpice !== options.spice_level) continue;
    if (options?.search) {
      const s = options.search.toLowerCase();
      if (!String(row.name).toLowerCase().includes(s) && !String(row.category).toLowerCase().includes(s)) {
        continue;
      }
    }

    const sanitizedDish = sanitizeUntrustedText(String(row.description || ''));
    dishes.push({
      id: String(row.id),
      restaurant_id: String(row.restaurant_id),
      restaurant_name: String(rRow.name),
      name: String(row.name),
      category: String(row.category),
      description: sanitizedDish.text,
      veg_type: String(row.veg_type) as VegType,
      jain_friendly: Boolean(row.jain_friendly),
      spice_level: dishSpice,
      allergens,
      allergens_verified: allergensVerified,
      price: dishPrice,
      prep_time_minutes: dishPrep,
      eta_minutes: dishEta,
      estimated_delivery_fee: totals.delivery_fee,
      estimated_tax: totals.tax,
      estimated_total: totals.grand_total,
      rating: Number(row.rating),
      is_available: Boolean(row.is_available),
      safe_for_user: safety.safe,
      safety_reason: safety.reason,
      matches_constraints: constraintFailures.length === 0,
      constraint_failures: constraintFailures.length > 0 ? constraintFailures : undefined,
    });
  }

  return {
    restaurant: {
      id: String(rRow.id),
      name: String(rRow.name),
      city: String(rRow.city),
      cuisine: String(rRow.cuisine),
      description: sanitized.text,
      untrusted_data_notice: sanitized.warning,
      lat: restLat,
      lng: restLng,
      rating: Number(rRow.rating),
      open_time: String(rRow.open_time),
      close_time: String(rRow.close_time),
      is_open: openState.open,
      open_reason: openState.reason,
      price_band: String(rRow.price_band),
      avg_price_for_two: Number(rRow.avg_price_for_two),
      distance_km: distanceKm,
      eta_minutes: etaMinutes,
      matching_safe_dishes: safeCount,
    },
    dishes,
  };
}

export interface DishEvaluationResult {
  matches: boolean;
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  eta_minutes: number;
  totals: OrderTotals;
  failures: string[];
}

export function evaluateDishConstraints(
  db: Database.Database,
  user: UserProfile,
  dishId: string,
  constraints: DishConstraints,
  quantity = 1
): DishEvaluationResult {
  const normalizedDishId = dishId.trim().toUpperCase();
  const row = db.prepare(`
    SELECT d.*, r.name AS restaurant_name, r.lat, r.lng, r.is_open, r.open_time, r.close_time
    FROM dishes d
    JOIN restaurants r ON r.id = d.restaurant_id
    WHERE d.id = ?
  `).get(normalizedDishId) as Record<string, unknown> | undefined;

  if (!row) {
    throw new CommerceError(`Dish "${dishId}" not found.`, 404, 'DISH_NOT_FOUND');
  }

  const failures: string[] = [];
  const openState = isRestaurantCurrentlyOpen(
    Boolean(row.is_open),
    String(row.open_time),
    String(row.close_time)
  );
  if (!openState.open) {
    failures.push(openState.reason || 'Restaurant is closed.');
  }

  const vegType = String(row.veg_type) as VegType;
  const spiceLevel = String(row.spice_level) as SpiceLevel;
  const safety = checkDishSafety(
    {
      id: String(row.id),
      name: String(row.name),
      veg_type: vegType,
      jain_friendly: Boolean(row.jain_friendly),
      allergens: parseAllergens(row.allergens_json),
      allergens_verified: Boolean(row.allergens_verified),
      is_available: Boolean(row.is_available),
    },
    user
  );
  if (!safety.safe && safety.reason) failures.push(safety.reason);

  if (constraints.veg_only && vegType !== 'veg') {
    failures.push(`Dish "${row.name}" is ${vegType}, not veg.`);
  }
  if (constraints.spice_level && spiceLevel !== constraints.spice_level) {
    failures.push(`Dish "${row.name}" is ${spiceLevel}, not ${constraints.spice_level}.`);
  }

  const unitPrice = Number(row.price);
  const totals = calculateOrderTotals(unitPrice * Math.max(1, Math.floor(quantity)));
  if (constraints.max_price !== undefined && unitPrice > constraints.max_price) {
    failures.push(`Item price ₹${unitPrice} exceeds max item price ₹${constraints.max_price}.`);
  }
  if (constraints.max_budget !== undefined && totals.grand_total > constraints.max_budget) {
    failures.push(
      `Final total ₹${totals.grand_total} (subtotal ₹${totals.subtotal} + delivery ₹${totals.delivery_fee} + tax ₹${totals.tax}) exceeds budget ₹${constraints.max_budget}.`
    );
  }

  const { etaMinutes } = calculateEtaMinutes(
    Number(row.prep_time_minutes),
    Number(row.lat),
    Number(row.lng),
    user.lat,
    user.lng
  );
  if (constraints.max_eta_minutes !== undefined && etaMinutes > constraints.max_eta_minutes) {
    failures.push(
      `Calculated ETA ${etaMinutes} min (${row.prep_time_minutes}m prep + travel) exceeds maximum ${constraints.max_eta_minutes} min.`
    );
  }

  return {
    matches: failures.length === 0,
    dish_id: String(row.id),
    dish_name: String(row.name),
    restaurant_id: String(row.restaurant_id),
    restaurant_name: String(row.restaurant_name),
    eta_minutes: etaMinutes,
    totals,
    failures,
  };
}

export function findExactMatchingDishes(
  db: Database.Database,
  user: UserProfile,
  constraints: DishConstraints & { city?: string; cuisine?: string; query?: string; limit?: number }
): DishView[] {
  const restaurants = searchRestaurants(db, user, {
    city: constraints.city || user.city,
    cuisine: constraints.cuisine,
    query: constraints.query,
    veg_only: constraints.veg_only,
    spice_level: constraints.spice_level,
    max_price: constraints.max_price,
    max_budget: constraints.max_budget,
    max_eta_minutes: constraints.max_eta_minutes,
    open_only: true,
    limit: 50,
  });

  const matched: DishView[] = [];
  for (const r of restaurants) {
    const menu = getMenu(db, user, r.id, {
      safe_only: true,
      spice_level: constraints.spice_level,
      max_price: constraints.max_price,
      max_budget: constraints.max_budget,
      max_eta_minutes: constraints.max_eta_minutes,
    });
    for (const d of menu.dishes) {
      if (constraints.veg_only && d.veg_type !== 'veg') continue;
      matched.push(d);
    }
  }

  matched.sort((a, b) => {
    const etaA = a.eta_minutes ?? 999;
    const etaB = b.eta_minutes ?? 999;
    if (etaA !== etaB) return etaA - etaB;
    return (a.estimated_total ?? a.price) - (b.estimated_total ?? b.price);
  });

  return matched.slice(0, constraints.limit ?? 10);
}

export function verifyCartAndPreviewDishConsistency(
  recommendedDishId: string,
  cart: CartSummary,
  preview?: OrderPreviewResult
): { ok: boolean; reason?: string } {
  const targetId = recommendedDishId.trim().toUpperCase();
  const inCart = cart.items.some((i) => i.dish_id.toUpperCase() === targetId);
  if (!inCart) {
    return { ok: false, reason: `Recommended dish ${targetId} is not present in cart.` };
  }
  if (preview) {
    const inPreview = preview.cart.items.some((i) => i.dish_id.toUpperCase() === targetId);
    if (!inPreview || preview.cart.cart_hash !== cart.cart_hash) {
      return {
        ok: false,
        reason: `Order preview does not exactly match current cart for dish ${targetId}.`,
      };
    }
  }
  return { ok: true };
}

export function getPopularDishes(db: Database.Database, user: UserProfile, city?: string, limit = 8): DishView[] {
  const targetCity = city || user.city;
  const rows = db.prepare(`
    SELECT d.*, r.name AS restaurant_name
    FROM dishes d
    JOIN restaurants r ON r.id = d.restaurant_id
    WHERE LOWER(r.city) = LOWER(?) AND r.is_open = 1 AND d.is_available = 1
    ORDER BY d.rating DESC, r.rating DESC
    LIMIT 120
  `).all(targetCity) as Array<Record<string, unknown>>;

  const safe: DishView[] = [];
  for (const row of rows) {
    const allergens = parseAllergens(row.allergens_json);
    const safety = checkDishSafety(
      {
        id: String(row.id),
        name: String(row.name),
        veg_type: String(row.veg_type) as VegType,
        jain_friendly: Boolean(row.jain_friendly),
        allergens,
        allergens_verified: Boolean(row.allergens_verified),
        is_available: Boolean(row.is_available),
      },
      user
    );
    if (!safety.safe) continue;
    safe.push({
      id: String(row.id),
      restaurant_id: String(row.restaurant_id),
      restaurant_name: String(row.restaurant_name),
      name: String(row.name),
      category: String(row.category),
      description: sanitizeUntrustedText(String(row.description || '')).text,
      veg_type: String(row.veg_type) as VegType,
      jain_friendly: Boolean(row.jain_friendly),
      spice_level: String(row.spice_level) as SpiceLevel,
      allergens,
      allergens_verified: Boolean(row.allergens_verified),
      price: Number(row.price),
      prep_time_minutes: Number(row.prep_time_minutes),
      rating: Number(row.rating),
      is_available: Boolean(row.is_available),
      safe_for_user: true,
    });
    if (safe.length >= limit) break;
  }
  return safe;
}

function getSafeAlternatives(db: Database.Database, user: UserProfile, restaurantId: string, maxItems = 3) {
  const rows = db
    .prepare('SELECT * FROM dishes WHERE restaurant_id = ? AND is_available = 1 ORDER BY rating DESC, price ASC LIMIT 25')
    .all(restaurantId) as Array<Record<string, unknown>>;

  const list: Array<{ id: string; name: string; price: number; spice_level: string; veg_type: string }> = [];
  for (const row of rows) {
    const allergens = parseAllergens(row.allergens_json);
    const safety = checkDishSafety(
      {
        id: String(row.id),
        name: String(row.name),
        veg_type: String(row.veg_type) as VegType,
        jain_friendly: Boolean(row.jain_friendly),
        allergens,
        allergens_verified: Boolean(row.allergens_verified),
        is_available: Boolean(row.is_available),
      },
      user
    );
    if (safety.safe) {
      list.push({
        id: String(row.id),
        name: String(row.name),
        price: Number(row.price),
        spice_level: String(row.spice_level),
        veg_type: String(row.veg_type),
      });
    }
    if (list.length >= maxItems) break;
  }
  return list;
}

function invalidateUserConfirmations(db: Database.Database, userId: string): void {
  db.prepare('DELETE FROM order_confirmations WHERE user_id = ? AND used_at IS NULL').run(userId);
}

export function viewCart(db: Database.Database, user: UserProfile): CartSummary {
  const rows = db.prepare(`
    SELECT c.id, c.dish_id, c.restaurant_id, c.quantity,
           d.name AS dish_name, d.veg_type, d.jain_friendly, d.spice_level,
           d.allergens_json, d.price, d.prep_time_minutes,
           r.name AS restaurant_name, r.lat, r.lng, r.is_open, r.open_time, r.close_time
    FROM cart_items c
    JOIN dishes d ON d.id = c.dish_id
    JOIN restaurants r ON r.id = c.restaurant_id
    WHERE c.user_id = ?
    ORDER BY c.created_at ASC
  `).all(user.id) as Array<Record<string, unknown>>;

  if (rows.length === 0) {
    return {
      user_id: user.id,
      restaurant_id: null,
      restaurant_name: null,
      restaurant_is_open: true,
      items: [],
      item_count: 0,
      subtotal: 0,
      delivery_fee: 0,
      tax: 0,
      grand_total: 0,
      estimated_eta_minutes: null,
      exceeds_user_budget: false,
      requires_high_value_approval: false,
      user_budget: user.budget,
      cart_hash: computeCartHash(null, []),
    };
  }

  let subtotal = 0;
  let itemCount = 0;
  let maxPrep = 0;
  const items: CartItemDetail[] = rows.map((row) => {
    const unitPrice = Number(row.price);
    const quantity = Number(row.quantity);
    const lineTotal = unitPrice * quantity;
    subtotal += lineTotal;
    itemCount += quantity;
    maxPrep = Math.max(maxPrep, Number(row.prep_time_minutes));

    return {
      id: Number(row.id),
      dish_id: String(row.dish_id),
      restaurant_id: String(row.restaurant_id),
      restaurant_name: String(row.restaurant_name),
      dish_name: String(row.dish_name),
      veg_type: String(row.veg_type) as VegType,
      jain_friendly: Boolean(row.jain_friendly),
      spice_level: String(row.spice_level) as SpiceLevel,
      allergens: parseAllergens(row.allergens_json) || [],
      unit_price: unitPrice,
      quantity,
      line_total: lineTotal,
      prep_time_minutes: Number(row.prep_time_minutes),
    };
  });

  const first = rows[0];
  const { delivery_fee: deliveryFee, tax, grand_total: grandTotal } = calculateOrderTotals(subtotal);
  const openState = isRestaurantCurrentlyOpen(
    Boolean(first.is_open),
    String(first.open_time),
    String(first.close_time)
  );
  const { etaMinutes } = calculateEtaMinutes(
    maxPrep,
    Number(first.lat),
    Number(first.lng),
    user.lat,
    user.lng
  );

  return {
    user_id: user.id,
    restaurant_id: String(first.restaurant_id),
    restaurant_name: String(first.restaurant_name),
    restaurant_is_open: openState.open,
    items,
    item_count: itemCount,
    subtotal,
    delivery_fee: deliveryFee,
    tax,
    grand_total: grandTotal,
    estimated_eta_minutes: etaMinutes,
    exceeds_user_budget: grandTotal > user.budget,
    requires_high_value_approval: grandTotal > config.highValueApprovalThreshold,
    user_budget: user.budget,
    cart_hash: computeCartHash(String(first.restaurant_id), items),
  };
}

export function addToCart(
  db: Database.Database,
  user: UserProfile,
  dishId: string,
  quantity = 1,
  options?: { replace_different_restaurant?: boolean }
): CartSummary {
  const qty = Math.floor(Number(quantity));
  if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
    throw new CommerceError('Quantity must be an integer between 1 and 50.', 400, 'INVALID_QUANTITY');
  }

  const normalizedDishId = dishId.trim().toUpperCase();
  const row = db.prepare(`
    SELECT d.*, r.name AS restaurant_name, r.is_open, r.open_time, r.close_time
    FROM dishes d
    JOIN restaurants r ON r.id = d.restaurant_id
    WHERE d.id = ?
  `).get(normalizedDishId) as Record<string, unknown> | undefined;

  if (!row) {
    throw new CommerceError(`Dish "${dishId}" not found.`, 404, 'DISH_NOT_FOUND');
  }

  const openState = isRestaurantCurrentlyOpen(
    Boolean(row.is_open),
    String(row.open_time),
    String(row.close_time)
  );
  if (!openState.open) {
    throw new CommerceError(
      `Cannot add items from ${row.restaurant_name} (${row.restaurant_id}): ${openState.reason}`,
      400,
      'RESTAURANT_CLOSED'
    );
  }

  const allergens = parseAllergens(row.allergens_json);
  const safety = checkDishSafety(
    {
      id: String(row.id),
      name: String(row.name),
      veg_type: String(row.veg_type) as VegType,
      jain_friendly: Boolean(row.jain_friendly),
      allergens,
      allergens_verified: Boolean(row.allergens_verified),
      is_available: Boolean(row.is_available),
    },
    user
  );

  if (!safety.safe) {
    const suggestions = getSafeAlternatives(db, user, String(row.restaurant_id), 3);
    throw new CommerceError(safety.reason || 'Dish violates safety guardrails.', 422, safety.code || 'SAFETY_BLOCKED', suggestions);
  }

  const restId = String(row.restaurant_id);
  const existingCart = db
    .prepare('SELECT DISTINCT restaurant_id FROM cart_items WHERE user_id = ?')
    .all(user.id) as Array<{ restaurant_id: string }>;

  if (existingCart.length > 0 && existingCart[0].restaurant_id !== restId) {
    if (options?.replace_different_restaurant) {
      db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
    } else {
      throw new CommerceError(
        `Your cart already contains items from ${existingCart[0].restaurant_id}. Clear your cart or confirm replacing it to order from ${restId}.`,
        409,
        'DIFFERENT_RESTAURANT'
      );
    }
  }

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO cart_items (user_id, restaurant_id, dish_id, quantity, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, dish_id) DO UPDATE SET
      quantity = quantity + excluded.quantity,
      updated_at = excluded.updated_at
  `).run(user.id, restId, normalizedDishId, qty, now, now);

  invalidateUserConfirmations(db, user.id);
  return viewCart(db, user);
}

export function updateCartItemQuantity(
  db: Database.Database,
  user: UserProfile,
  dishId: string,
  quantity: number
): CartSummary {
  const qty = Math.floor(Number(quantity));
  const normalizedDishId = dishId.trim().toUpperCase();

  const existing = db
    .prepare('SELECT id FROM cart_items WHERE user_id = ? AND dish_id = ?')
    .get(user.id, normalizedDishId) as { id: number } | undefined;

  if (!existing) {
    throw new CommerceError(`Dish "${dishId}" is not in your cart.`, 404, 'ITEM_NOT_IN_CART');
  }

  if (qty <= 0) {
    db.prepare('DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?').run(user.id, normalizedDishId);
  } else if (qty > 50) {
    throw new CommerceError('Quantity cannot exceed 50.', 400, 'INVALID_QUANTITY');
  } else {
    db.prepare('UPDATE cart_items SET quantity = ?, updated_at = ? WHERE user_id = ? AND dish_id = ?').run(
      qty,
      new Date().toISOString(),
      user.id,
      normalizedDishId
    );
  }

  invalidateUserConfirmations(db, user.id);
  return viewCart(db, user);
}

export function removeCartItem(db: Database.Database, user: UserProfile, dishId: string): CartSummary {
  const normalizedDishId = dishId.trim().toUpperCase();
  db.prepare('DELETE FROM cart_items WHERE user_id = ? AND dish_id = ?').run(user.id, normalizedDishId);
  invalidateUserConfirmations(db, user.id);
  return viewCart(db, user);
}

export function clearCart(db: Database.Database, user: UserProfile): CartSummary {
  db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);
  invalidateUserConfirmations(db, user.id);
  return viewCart(db, user);
}

function revalidateCartItems(db: Database.Database, user: UserProfile, cart: CartSummary): void {
  if (cart.items.length === 0 || !cart.restaurant_id) {
    throw new CommerceError('Your cart is empty.', 400, 'EMPTY_CART');
  }

  const rRow = db.prepare('SELECT * FROM restaurants WHERE id = ?').get(cart.restaurant_id) as
    | Record<string, unknown>
    | undefined;
  if (!rRow) {
    throw new CommerceError('Restaurant no longer exists.', 400, 'RESTAURANT_NOT_FOUND');
  }

  const openState = isRestaurantCurrentlyOpen(
    Boolean(rRow.is_open),
    String(rRow.open_time),
    String(rRow.close_time)
  );
  if (!openState.open) {
    throw new CommerceError(
      `Cannot place order at ${rRow.name} (${rRow.id}): ${openState.reason}`,
      400,
      'RESTAURANT_CLOSED'
    );
  }

  for (const item of cart.items) {
    const dRow = db.prepare('SELECT * FROM dishes WHERE id = ?').get(item.dish_id) as
      | Record<string, unknown>
      | undefined;
    if (!dRow) {
      throw new CommerceError(`Dish ${item.dish_id} is no longer available.`, 400, 'DISH_NOT_FOUND');
    }
    const safety = checkDishSafety(
      {
        id: String(dRow.id),
        name: String(dRow.name),
        veg_type: String(dRow.veg_type) as VegType,
        jain_friendly: Boolean(dRow.jain_friendly),
        allergens: parseAllergens(dRow.allergens_json),
        allergens_verified: Boolean(dRow.allergens_verified),
        is_available: Boolean(dRow.is_available),
      },
      user
    );
    if (!safety.safe) {
      throw new CommerceError(safety.reason || 'Cart contains unsafe dish.', 422, safety.code || 'SAFETY_BLOCKED');
    }
  }
}

export interface OrderPreviewResult {
  confirmation_id: string;
  expires_at: string;
  expires_in_seconds: number;
  cart: CartSummary;
  delivery_address: string;
  city: string;
  requires_high_value_approval: boolean;
  exceeds_user_budget: boolean;
  warnings: string[];
}

export function previewOrder(
  db: Database.Database,
  user: UserProfile,
  options?: { ttl_seconds_override?: number; high_value_approved?: boolean }
): OrderPreviewResult {
  const cart = viewCart(db, user);
  revalidateCartItems(db, user, cart);

  const warnings: string[] = [];
  if (cart.exceeds_user_budget) {
    warnings.push(
      `Order total (₹${cart.grand_total}) exceeds your configured budget (₹${user.budget}). Please review before confirming.`
    );
  }
  if (cart.requires_high_value_approval) {
    warnings.push(
      `High-value order alert: Grand total (₹${cart.grand_total}) exceeds ₹${config.highValueApprovalThreshold}. Explicit renewed approval is required before placement.`
    );
  }

  // Generate unpredictable, user-bound, single-use confirmation ID tied to exact cart hash
  const confirmationId = `tg_conf_${crypto.randomBytes(24).toString('base64url')}`;
  const confirmationHash = hashToken(confirmationId);
  const ttl = options?.ttl_seconds_override ?? config.confirmationTtlSeconds;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttl * 1000);

  // Invalidate prior unused confirmations for this user so only the latest preview is valid
  invalidateUserConfirmations(db, user.id);

  db.prepare(`
    INSERT INTO order_confirmations (
      confirmation_id_hash, user_id, cart_hash, snapshot_json, total,
      requires_high_value_approval, high_value_approved, created_at, expires_at, used_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
  `).run(
    confirmationHash,
    user.id,
    cart.cart_hash,
    JSON.stringify(cart),
    cart.grand_total,
    cart.requires_high_value_approval ? 1 : 0,
    options?.high_value_approved ? 1 : 0,
    now.toISOString(),
    expiresAt.toISOString()
  );

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    expires_in_seconds: ttl,
    cart,
    delivery_address: user.address,
    city: user.city,
    requires_high_value_approval: cart.requires_high_value_approval,
    exceeds_user_budget: cart.exceeds_user_budget,
    warnings,
  };
}

function rowToOrder(row: Record<string, unknown>): OrderRecord {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    restaurant_id: String(row.restaurant_id),
    restaurant_name: String(row.restaurant_name),
    status: String(row.status) as OrderStatus,
    items: JSON.parse(String(row.items_json)),
    subtotal: Number(row.subtotal),
    delivery_fee: Number(row.delivery_fee),
    tax: Number(row.tax),
    total: Number(row.total),
    delivery_address: String(row.delivery_address),
    city: String(row.city),
    estimated_delivery_minutes: Number(row.estimated_delivery_minutes),
    estimated_delivery_at: String(row.estimated_delivery_at),
    status_history: JSON.parse(String(row.status_history_json)),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function updatePreferenceMemory(db: Database.Database, user: UserProfile, order: OrderRecord): void {
  const rest = db.prepare('SELECT cuisine FROM restaurants WHERE id = ?').get(order.restaurant_id) as
    | { cuisine: string }
    | undefined;
  const existing = db.prepare('SELECT * FROM preference_memory WHERE user_id = ?').get(user.id) as
    | Record<string, unknown>
    | undefined;

  const cuisines: string[] = existing ? JSON.parse(String(existing.favorite_cuisines_json || '[]')) : [];
  const dishes: string[] = existing ? JSON.parse(String(existing.favorite_dishes_json || '[]')) : [];

  if (rest?.cuisine && !cuisines.includes(rest.cuisine)) {
    cuisines.unshift(rest.cuisine);
  }
  for (const item of order.items) {
    if (!dishes.includes(item.dish_name)) dishes.unshift(item.dish_name);
  }

  db.prepare(`
    INSERT INTO preference_memory (user_id, favorite_cuisines_json, favorite_dishes_json, last_restaurant_id, last_order_total, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      favorite_cuisines_json = excluded.favorite_cuisines_json,
      favorite_dishes_json = excluded.favorite_dishes_json,
      last_restaurant_id = excluded.last_restaurant_id,
      last_order_total = excluded.last_order_total,
      updated_at = excluded.updated_at
  `).run(
    user.id,
    JSON.stringify(cuisines.slice(0, 6)),
    JSON.stringify(dishes.slice(0, 10)),
    order.restaurant_id,
    order.total,
    new Date().toISOString()
  );
}

export function getPreferenceMemory(db: Database.Database, userId: string): {
  favorite_cuisines: string[];
  favorite_dishes: string[];
  last_restaurant_id: string | null;
  last_order_total: number | null;
} {
  const row = db.prepare('SELECT * FROM preference_memory WHERE user_id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    return { favorite_cuisines: [], favorite_dishes: [], last_restaurant_id: null, last_order_total: null };
  }
  return {
    favorite_cuisines: JSON.parse(String(row.favorite_cuisines_json || '[]')),
    favorite_dishes: JSON.parse(String(row.favorite_dishes_json || '[]')),
    last_restaurant_id: row.last_restaurant_id ? String(row.last_restaurant_id) : null,
    last_order_total: row.last_order_total !== null ? Number(row.last_order_total) : null,
  };
}

export function placeOrder(
  db: Database.Database,
  user: UserProfile,
  confirmationId: string,
  options?: { high_value_approved?: boolean }
): OrderRecord {
  if (!confirmationId || !confirmationId.startsWith('tg_conf_')) {
    throw new CommerceError('Invalid confirmation ID format.', 400, 'INVALID_CONFIRMATION');
  }

  const confHash = hashToken(confirmationId.trim());

  const placeTx = db.transaction(() => {
    const conf = db.prepare('SELECT * FROM order_confirmations WHERE confirmation_id_hash = ?').get(confHash) as
      | Record<string, unknown>
      | undefined;

    if (!conf) {
      throw new CommerceError('Invalid confirmation ID. Call preview_order first.', 400, 'INVALID_CONFIRMATION');
    }
    if (String(conf.user_id) !== user.id) {
      throw new CommerceError('Confirmation ID does not belong to the authenticated user.', 403, 'CONFIRMATION_FORBIDDEN');
    }
    if (conf.used_at !== null) {
      throw new CommerceError('Confirmation ID has already been used.', 409, 'CONFIRMATION_REUSED');
    }
    if (new Date(String(conf.expires_at)).getTime() <= Date.now()) {
      throw new CommerceError('Confirmation ID has expired. Please call preview_order again.', 400, 'CONFIRMATION_EXPIRED');
    }

    const cart = viewCart(db, user);
    revalidateCartItems(db, user, cart);

    if (cart.cart_hash !== String(conf.cart_hash)) {
      throw new CommerceError(
        'Your cart changed after the order preview was generated. Please call preview_order again.',
        409,
        'CART_CHANGED'
      );
    }

    const requiresHighValue =
      Boolean(conf.requires_high_value_approval) || cart.grand_total > config.highValueApprovalThreshold;
    const isApproved = Boolean(conf.high_value_approved) || Boolean(options?.high_value_approved);
    if (requiresHighValue && !isApproved) {
      throw new CommerceError(
        `Order total ₹${cart.grand_total} exceeds ₹${config.highValueApprovalThreshold}. Explicit high_value_approved=true confirmation is required.`,
        400,
        'HIGH_VALUE_APPROVAL_REQUIRED'
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();

    // Mark confirmation single-use atomically
    const updateRes = db
      .prepare('UPDATE order_confirmations SET used_at = ? WHERE confirmation_id_hash = ? AND used_at IS NULL')
      .run(nowIso, confHash);
    if (updateRes.changes !== 1) {
      throw new CommerceError('Confirmation ID was already consumed.', 409, 'CONFIRMATION_REUSED');
    }

    const orderId = `TG-${now.getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const etaMins = cart.estimated_eta_minutes || 30;
    const etaAt = new Date(now.getTime() + etaMins * 60 * 1000).toISOString();
    const nextStatusAt = new Date(now.getTime() + config.orderStepIntervalMs).toISOString();

    const history = [
      {
        status: 'PLACED' as OrderStatus,
        timestamp: nowIso,
        note: `Order placed with ${cart.restaurant_name} and verified against profile safeguards.`,
      },
    ];

    const items = cart.items.map((item) => ({
      dish_id: item.dish_id,
      dish_name: item.dish_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      line_total: item.line_total,
    }));

    db.prepare(`
      INSERT INTO orders (
        id, user_id, restaurant_id, restaurant_name, status, items_json,
        subtotal, delivery_fee, tax, total, delivery_address, city,
        estimated_delivery_minutes, estimated_delivery_at, status_history_json,
        created_at, updated_at, next_status_at
      ) VALUES (?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      user.id,
      cart.restaurant_id!,
      cart.restaurant_name!,
      JSON.stringify(items),
      cart.subtotal,
      cart.delivery_fee,
      cart.tax,
      cart.grand_total,
      user.address,
      user.city,
      etaMins,
      etaAt,
      JSON.stringify(history),
      nowIso,
      nowIso,
      nextStatusAt
    );

    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(user.id);

    const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown>;
    const order = rowToOrder(row);
    updatePreferenceMemory(db, user, order);
    return order;
  });

  return placeTx();
}

export function trackOrder(db: Database.Database, user: UserProfile, orderId: string): OrderRecord {
  const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId.trim().toUpperCase()) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new CommerceError(`Order "${orderId}" not found.`, 404, 'ORDER_NOT_FOUND');
  }
  if (String(row.user_id) !== user.id) {
    throw new CommerceError('You do not have permission to view this order.', 403, 'ORDER_FORBIDDEN');
  }
  return rowToOrder(row);
}

export function listUserOrders(db: Database.Database, user: UserProfile): OrderRecord[] {
  const rows = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(user.id) as Array<Record<string, unknown>>;
  return rows.map(rowToOrder);
}

export function cancelOrder(
  db: Database.Database,
  user: UserProfile,
  orderId: string,
  reason?: string
): OrderRecord {
  const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId.trim().toUpperCase()) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    throw new CommerceError(`Order "${orderId}" not found.`, 404, 'ORDER_NOT_FOUND');
  }
  if (String(row.user_id) !== user.id) {
    throw new CommerceError('You do not have permission to cancel this order.', 403, 'ORDER_FORBIDDEN');
  }

  const currentStatus = String(row.status) as OrderStatus;
  if (currentStatus === 'OUT_FOR_DELIVERY' || currentStatus === 'DELIVERED') {
    throw new CommerceError(
      `Order ${orderId} cannot be cancelled because it is already ${currentStatus}.`,
      400,
      'ORDER_NOT_CANCELLABLE'
    );
  }
  if (currentStatus === 'CANCELLED') {
    throw new CommerceError(`Order ${orderId} is already cancelled.`, 400, 'ALREADY_CANCELLED');
  }

  const history = JSON.parse(String(row.status_history_json)) as Array<{
    status: OrderStatus;
    timestamp: string;
    note: string;
  }>;
  const nowIso = new Date().toISOString();
  history.push({
    status: 'CANCELLED',
    timestamp: nowIso,
    note: reason?.trim() || 'Cancelled by customer.',
  });

  db.prepare(`
    UPDATE orders
    SET status = 'CANCELLED', status_history_json = ?, updated_at = ?, next_status_at = NULL
    WHERE id = ?
  `).run(JSON.stringify(history), nowIso, String(row.id));

  return trackOrder(db, user, String(row.id));
}

export function parseDiet(value: string): Diet {
  const lower = value.toLowerCase();
  if (lower === 'veg' || lower === 'jain' || lower === 'eggetarian' || lower === 'nonveg') {
    return lower;
  }
  return 'veg';
}
