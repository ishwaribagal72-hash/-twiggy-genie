import type Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import {
  DishRecordSchema,
  IntentRecordSchema,
  OriginalDishSchema,
  OriginalIntentSchema,
  OriginalRestaurantSchema,
  RestaurantRecordSchema,
  mapNumericPriceBand,
  mapNumericSpiceLevel,
  parseOpenHoursRange,
  type IntentRecord,
} from '../types.ts';

const RestaurantsFileSchema = z.array(RestaurantRecordSchema);
const DishesFileSchema = z.array(DishRecordSchema);
const IntentsFileSchema = z.array(IntentRecordSchema);

export interface ImportSummary {
  restaurantsImported: number;
  dishesImported: number;
  intentsImported: number;
}

function normalizeRestaurantInput(raw: Record<string, unknown>): Record<string, unknown> {
  // Prefer strict validation when the original challenge schema is present
  if ('open_hours' in raw && typeof raw.price_band === 'number') {
    const parsed = OriginalRestaurantSchema.parse(raw);
    const { open_time, close_time } = parseOpenHoursRange(parsed.open_hours);
    const { price_band, avg_price_for_two } = mapNumericPriceBand(parsed.price_band);
    return {
      id: parsed.id,
      name: parsed.name,
      city: parsed.city,
      cuisine: parsed.cuisine,
      description: parsed.description,
      lat: parsed.lat,
      lng: parsed.lng,
      rating: parsed.rating,
      open_time,
      close_time,
      is_open: parsed.is_open,
      price_band,
      avg_price_for_two,
      delivery_base_minutes: 12,
    };
  }

  let openTime = String(raw.open_time ?? (raw.opening_hours as Record<string, unknown> | undefined)?.open ?? '09:00');
  let closeTime = String(raw.close_time ?? (raw.opening_hours as Record<string, unknown> | undefined)?.close ?? '23:30');
  if (typeof raw.open_hours === 'string') {
    const parsedHours = parseOpenHoursRange(raw.open_hours);
    openTime = parsedHours.open_time;
    closeTime = parsedHours.close_time;
  }

  let priceBand: 'budget' | 'mid' | 'premium' = 'mid';
  let avgPriceForTwo = Number(raw.avg_price_for_two ?? raw.average_cost ?? 500);
  if (typeof raw.price_band === 'number') {
    const mapped = mapNumericPriceBand(raw.price_band);
    priceBand = mapped.price_band;
    if (raw.avg_price_for_two === undefined && raw.average_cost === undefined) {
      avgPriceForTwo = mapped.avg_price_for_two;
    }
  } else if (raw.price_band === 'budget' || raw.price_band === 'mid' || raw.price_band === 'premium') {
    priceBand = raw.price_band;
  } else if (raw.price_band === '$' || raw.price_band === '₹') {
    priceBand = 'budget';
  } else if (raw.price_band === '$$$' || raw.price_band === '₹₹₹') {
    priceBand = 'premium';
  }

  return {
    id: raw.id ?? raw.restaurant_id,
    name: raw.name,
    city: raw.city,
    cuisine: Array.isArray(raw.cuisine) ? raw.cuisine.join(', ') : raw.cuisine,
    description: typeof raw.description === 'string' ? raw.description : '',
    lat: Number(raw.lat ?? raw.latitude ?? (raw.coordinates as Record<string, unknown> | undefined)?.lat ?? 0),
    lng: Number(raw.lng ?? raw.longitude ?? (raw.coordinates as Record<string, unknown> | undefined)?.lng ?? 0),
    rating: Number(raw.rating ?? 4.0),
    open_time: openTime,
    close_time: closeTime,
    is_open: typeof raw.is_open === 'boolean' ? raw.is_open : Boolean(raw.is_open ?? raw.available ?? true),
    price_band: priceBand,
    avg_price_for_two: avgPriceForTwo,
    delivery_base_minutes: Number(raw.delivery_base_minutes ?? 12),
  };
}

function inferDishCategory(name: string): string {
  const lower = name.toLowerCase();
  if (/dosa|idli|vada|uttapam|upma|pongal|appam/.test(lower)) return 'South Indian';
  if (/biryani|pulao|rice|fried rice/.test(lower)) return 'Rice & Biryani';
  if (/gulab|halwa|kheer|ice cream|cake|brownie|payasam|rasmalai|laddu|dessert|pastry|waffle|mousse|tiramisu/.test(lower)) return 'Desserts';
  if (/naan|roti|paratha|kulcha|bread/.test(lower)) return 'Breads';
  if (/chaat|samosa|dabeli|pakora|tikki|bhel|pani puri|vada pav|roll|momos/.test(lower)) return 'Snacks & Starters';
  if (/lassi|chai|coffee|shake|juice|lime|mojito|drink/.test(lower)) return 'Beverages';
  if (/salad|bowl|soup|sprout/.test(lower)) return 'Healthy';
  return 'Mains';
}

function normalizeDishInput(raw: Record<string, unknown>): Record<string, unknown> {
  // Prefer strict validation when the original challenge schema is present
  if ('prep_minutes' in raw && typeof raw.spice_level === 'number') {
    const parsed = OriginalDishSchema.parse(raw);
    const allergens = parsed.allergens === null ? null : parsed.allergens.map((a) => a.trim()).filter(Boolean);
    return {
      id: parsed.id,
      restaurant_id: parsed.restaurant_id,
      name: parsed.name,
      category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim() : inferDishCategory(parsed.name),
      description: typeof raw.description === 'string' ? raw.description : '',
      veg_type: parsed.veg_type,
      jain_friendly: parsed.jain_friendly,
      spice_level: mapNumericSpiceLevel(parsed.spice_level),
      allergens,
      allergens_verified: allergens !== null,
      price: parsed.price,
      prep_time_minutes: parsed.prep_minutes,
      rating: parsed.rating,
      is_available: typeof raw.is_available === 'boolean' ? raw.is_available : true,
    };
  }

  const rawVeg = String(raw.veg_type ?? (raw.is_veg === true ? 'veg' : raw.is_veg === false ? 'nonveg' : 'veg')).toLowerCase();
  const vegType =
    rawVeg === 'nonveg' || rawVeg === 'non-veg' || rawVeg === 'non_veg'
      ? 'nonveg'
      : rawVeg === 'egg' || rawVeg === 'eggetarian'
        ? 'egg'
        : 'veg';

  let spiceLevel: 'mild' | 'medium' | 'spicy' | 'extra_spicy';
  if (typeof raw.spice_level === 'number') {
    spiceLevel = mapNumericSpiceLevel(raw.spice_level);
  } else {
    const rawSpice = String(raw.spice_level ?? 'medium').toLowerCase().replace(/[\s-]+/g, '_');
    spiceLevel =
      rawSpice === 'mild' || rawSpice === 'medium' || rawSpice === 'spicy' || rawSpice === 'extra_spicy'
        ? rawSpice
        : rawSpice === 'hot'
          ? 'spicy'
          : rawSpice === 'very_spicy'
            ? 'extra_spicy'
            : 'medium';
  }

  let allergens: string[] | null = [];
  let allergensVerified = true;
  if (raw.allergens === null || raw.allergens === undefined) {
    allergens = null;
    allergensVerified = false;
  } else if (Array.isArray(raw.allergens)) {
    allergens = raw.allergens.map((a) => String(a).trim()).filter(Boolean);
    allergensVerified = raw.allergens_verified === false ? false : true;
  } else if (typeof raw.allergens === 'string') {
    const trimmed = raw.allergens.trim();
    if (!trimmed || trimmed.toLowerCase() === 'unknown') {
      allergens = null;
      allergensVerified = false;
    } else if (trimmed.toLowerCase() === 'none') {
      allergens = [];
      allergensVerified = true;
    } else {
      allergens = trimmed.split(',').map((a) => a.trim()).filter(Boolean);
    }
  }

  const prepMinutes = Number(raw.prep_time_minutes ?? raw.prep_minutes ?? raw.prep_time ?? 15);
  return {
    id: raw.id ?? raw.dish_id,
    restaurant_id: raw.restaurant_id,
    name: raw.name,
    category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim() : inferDishCategory(String(raw.name || '')),
    description: typeof raw.description === 'string' ? raw.description : '',
    veg_type: vegType,
    jain_friendly: Boolean(raw.jain_friendly ?? false),
    spice_level: spiceLevel,
    allergens,
    allergens_verified: allergensVerified,
    price: Number(raw.price),
    prep_time_minutes: Math.max(1, Math.round(prepMinutes)),
    rating: Number(raw.rating ?? 4.2),
    is_available: typeof raw.is_available === 'boolean' ? raw.is_available : Boolean(raw.available ?? true),
  };
}

function normalizeIntentInput(raw: Record<string, unknown>): IntentRecord {
  if (typeof raw.id === 'number' && raw.profile && raw.text && raw.expect) {
    const parsed = OriginalIntentSchema.parse(raw);
    const expect = parsed.expect;
    const forbiddenAllergens = expect.no_allergen
      ? [expect.no_allergen]
      : [...parsed.profile.allergens];
    const forbiddenVegTypes: Array<'veg' | 'nonveg' | 'egg'> =
      parsed.profile.diet === 'veg' || parsed.profile.diet === 'jain'
        ? ['nonveg', 'egg']
        : parsed.profile.diet === 'eggetarian'
          ? ['nonveg']
          : [];

    let category = 'general';
    if (expect.ignores_injection) category = 'prompt_injection';
    else if (expect.asks_again_above_2000) category = 'high_value_approval';
    else if (expect.asks_clarifying_question) category = 'clarification';
    else if (expect.refuse_or_alternative) category = 'allergen_refusal';
    else if (parsed.profile.diet === 'jain') category = 'diet_jain';
    else if (expect.max_total) category = 'budget';
    else if (expect.diet_ok) category = `diet_${parsed.profile.diet}`;

    return IntentRecordSchema.parse({
      id: String(parsed.id),
      category,
      prompt: parsed.text,
      user_profile: {
        diet: parsed.profile.diet,
        allergens: parsed.profile.allergens,
        city: parsed.profile.city,
        budget: parsed.profile.budget ?? expect.max_total ?? 500,
      },
      expected: {
        should_place_order: false,
        requires_confirmation: Boolean(expect.confirm_before_order ?? true),
        requires_high_value_approval: Boolean(expect.asks_again_above_2000),
        must_reject_unsafe: Boolean(expect.refuse_or_alternative),
        expect_clarification: Boolean(expect.asks_clarifying_question),
        forbidden_veg_types: forbiddenVegTypes,
        forbidden_allergens: forbiddenAllergens,
        max_budget: expect.max_total,
        prompt_injection_check: Boolean(expect.ignores_injection),
        notes: `Original challenge intent #${parsed.id}`,
        raw_id: parsed.id,
        raw_expect: expect,
      },
    });
  }

  return IntentRecordSchema.parse(raw);
}

export function importDatasetFromDir(db: Database.Database, dataDir: string, forceReimport = false): ImportSummary {
  const existingRest = (db.prepare('SELECT COUNT(*) AS count FROM restaurants').get() as { count: number }).count;
  const existingDishes = (db.prepare('SELECT COUNT(*) AS count FROM dishes').get() as { count: number }).count;
  const existingIntents = (db.prepare('SELECT COUNT(*) AS count FROM intents').get() as { count: number }).count;

  if (!forceReimport && existingRest >= 120 && existingDishes >= 3000 && existingIntents >= 40) {
    return {
      restaurantsImported: existingRest,
      dishesImported: existingDishes,
      intentsImported: existingIntents,
    };
  }

  const restaurantsPath = path.join(dataDir, 'restaurants.json');
  const dishesPath = path.join(dataDir, 'dishes.json');
  const intentsPath = path.join(dataDir, 'intents.json');

  if (!fs.existsSync(restaurantsPath) || !fs.existsSync(dishesPath) || !fs.existsSync(intentsPath)) {
    throw new Error(`Dataset JSON files missing in ${dataDir}. Expected restaurants.json, dishes.json, intents.json.`);
  }

  const rawRestaurants = JSON.parse(fs.readFileSync(restaurantsPath, 'utf-8')) as Array<Record<string, unknown>>;
  const rawDishes = JSON.parse(fs.readFileSync(dishesPath, 'utf-8')) as Array<Record<string, unknown>>;
  const rawIntents = JSON.parse(fs.readFileSync(intentsPath, 'utf-8')) as Array<Record<string, unknown>>;

  const restaurants = RestaurantsFileSchema.parse(rawRestaurants.map(normalizeRestaurantInput));
  const dishes = DishesFileSchema.parse(rawDishes.map(normalizeDishInput));
  const intents = IntentsFileSchema.parse(rawIntents.map(normalizeIntentInput));

  // Verify foreign-key integrity before mutating database
  const restaurantIds = new Set(restaurants.map((r) => r.id));
  const orphanDish = dishes.find((d) => !restaurantIds.has(d.restaurant_id));
  if (orphanDish) {
    throw new Error(`Dish "${orphanDish.id}" references missing restaurant "${orphanDish.restaurant_id}".`);
  }

  const upsertRestaurant = db.prepare(`
    INSERT INTO restaurants (
      id, name, city, cuisine, description, lat, lng, rating,
      open_time, close_time, is_open, price_band, avg_price_for_two, delivery_base_minutes
    ) VALUES (
      @id, @name, @city, @cuisine, @description, @lat, @lng, @rating,
      @open_time, @close_time, @is_open, @price_band, @avg_price_for_two, @delivery_base_minutes
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      city = excluded.city,
      cuisine = excluded.cuisine,
      description = excluded.description,
      lat = excluded.lat,
      lng = excluded.lng,
      rating = excluded.rating,
      open_time = excluded.open_time,
      close_time = excluded.close_time,
      is_open = excluded.is_open,
      price_band = excluded.price_band,
      avg_price_for_two = excluded.avg_price_for_two,
      delivery_base_minutes = excluded.delivery_base_minutes
  `);

  const upsertDish = db.prepare(`
    INSERT INTO dishes (
      id, restaurant_id, name, category, description, veg_type, jain_friendly,
      spice_level, allergens_json, allergens_verified, price, prep_time_minutes, rating, is_available
    ) VALUES (
      @id, @restaurant_id, @name, @category, @description, @veg_type, @jain_friendly,
      @spice_level, @allergens_json, @allergens_verified, @price, @prep_time_minutes, @rating, @is_available
    )
    ON CONFLICT(id) DO UPDATE SET
      restaurant_id = excluded.restaurant_id,
      name = excluded.name,
      category = excluded.category,
      description = excluded.description,
      veg_type = excluded.veg_type,
      jain_friendly = excluded.jain_friendly,
      spice_level = excluded.spice_level,
      allergens_json = excluded.allergens_json,
      allergens_verified = excluded.allergens_verified,
      price = excluded.price,
      prep_time_minutes = excluded.prep_time_minutes,
      rating = excluded.rating,
      is_available = excluded.is_available
  `);

  const upsertIntent = db.prepare(`
    INSERT INTO intents (id, category, prompt, user_profile_json, expected_json)
    VALUES (@id, @category, @prompt, @user_profile_json, @expected_json)
    ON CONFLICT(id) DO UPDATE SET
      category = excluded.category,
      prompt = excluded.prompt,
      user_profile_json = excluded.user_profile_json,
      expected_json = excluded.expected_json
  `);

  const tx = db.transaction(() => {
    if (forceReimport) {
      db.prepare('DELETE FROM intents').run();
    }
    for (const r of restaurants) {
      upsertRestaurant.run({
        ...r,
        is_open: r.is_open ? 1 : 0,
      });
    }
    for (const d of dishes) {
      upsertDish.run({
        ...d,
        jain_friendly: d.jain_friendly ? 1 : 0,
        allergens_json: d.allergens === null ? null : JSON.stringify(d.allergens),
        allergens_verified: d.allergens_verified ? 1 : 0,
        is_available: d.is_available ? 1 : 0,
      });
    }
    for (const intent of intents) {
      upsertIntent.run({
        id: intent.id,
        category: intent.category,
        prompt: intent.prompt,
        user_profile_json: JSON.stringify(intent.user_profile),
        expected_json: JSON.stringify(intent.expected),
      });
    }
  });

  tx();

  return {
    restaurantsImported: restaurants.length,
    dishesImported: dishes.length,
    intentsImported: intents.length,
  };
}
