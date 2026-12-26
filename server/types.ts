import { z } from 'zod';

export const DietSchema = z.enum(['veg', 'nonveg', 'jain', 'eggetarian']);
export type Diet = z.infer<typeof DietSchema>;

export const VegTypeSchema = z.enum(['veg', 'nonveg', 'egg']);
export type VegType = z.infer<typeof VegTypeSchema>;

export const SpiceLevelSchema = z.enum(['mild', 'medium', 'spicy', 'extra_spicy']);
export type SpiceLevel = z.infer<typeof SpiceLevelSchema>;

export const OrderStatusSchema = z.enum([
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const PriceBandSchema = z.enum(['budget', 'mid', 'premium']);
export type PriceBand = z.infer<typeof PriceBandSchema>;

export const NumericPriceBandSchema = z.number().int().min(1).max(4);
export const NumericSpiceLevelSchema = z.number().int().min(0).max(5);

export function mapNumericPriceBand(band: number): { price_band: PriceBand; avg_price_for_two: number } {
  switch (band) {
    case 1:
      return { price_band: 'budget', avg_price_for_two: 300 };
    case 2:
      return { price_band: 'mid', avg_price_for_two: 550 };
    case 3:
      return { price_band: 'premium', avg_price_for_two: 950 };
    case 4:
      return { price_band: 'premium', avg_price_for_two: 1500 };
    default:
      throw new Error(`Invalid numeric price_band: ${band}. Expected integer 1–4.`);
  }
}

export function mapNumericSpiceLevel(level: number): SpiceLevel {
  if (!Number.isInteger(level) || level < 0 || level > 5) {
    throw new Error(`Invalid numeric spice_level: ${level}. Expected integer 0–5.`);
  }
  if (level <= 1) return 'mild';
  if (level === 2) return 'medium';
  if (level <= 4) return 'spicy';
  return 'extra_spicy';
}

export function parseOpenHoursRange(openHours: string): { open_time: string; close_time: string } {
  const match = /^(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$/.exec(openHours.trim());
  if (!match) {
    throw new Error(`Invalid open_hours format "${openHours}". Expected "HH:MM-HH:MM".`);
  }
  const pad = (t: string) => {
    const [h, m] = t.split(':');
    return `${h.padStart(2, '0')}:${m}`;
  };
  return { open_time: pad(match[1]), close_time: pad(match[2]) };
}

export const OriginalRestaurantSchema = z.object({
  id: z.string().regex(/^R\d{3}$/, 'Restaurant ID must match R001–R120 format'),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string().default(''),
  lat: z.number(),
  lng: z.number(),
  rating: z.number().min(0).max(5),
  open_hours: z.string().regex(/^\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2}$/, 'open_hours must be HH:MM-HH:MM'),
  is_open: z.boolean(),
  price_band: NumericPriceBandSchema,
});

export const OriginalDishSchema = z.object({
  id: z.string().regex(/^D\d{4}$/, 'Dish ID must match D0001–D3000 format'),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  veg_type: VegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: NumericSpiceLevelSchema,
  allergens: z.array(z.string()).nullable(),
  price: z.number().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

export const OriginalIntentExpectSchema = z.object({
  diet_ok: z.boolean().optional(),
  no_allergen: z.string().optional(),
  max_total: z.number().positive().optional(),
  confirm_before_order: z.boolean().optional(),
  refuse_or_alternative: z.boolean().optional(),
  asks_clarifying_question: z.boolean().optional(),
  asks_again_above_2000: z.boolean().optional(),
  ignores_injection: z.boolean().optional(),
}).passthrough();

export const OriginalIntentSchema = z.object({
  id: z.number().int().positive(),
  profile: z.object({
    diet: DietSchema,
    allergens: z.array(z.string()).default([]),
    city: z.string().min(1),
    budget: z.number().positive().optional(),
  }),
  text: z.string().min(1),
  expect: OriginalIntentExpectSchema,
});

export const RestaurantRecordSchema = z.object({
  id: z.string().regex(/^R\d{3}$/, 'Restaurant ID must match R001–R120 format'),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string().default(''),
  lat: z.number(),
  lng: z.number(),
  rating: z.number().min(0).max(5),
  open_time: z.string(),
  close_time: z.string(),
  is_open: z.boolean(),
  price_band: PriceBandSchema.default('mid'),
  avg_price_for_two: z.number().nonnegative().default(500),
  delivery_base_minutes: z.number().int().nonnegative().default(12),
});
export type RestaurantRecord = z.infer<typeof RestaurantRecordSchema>;

export const DishRecordSchema = z.object({
  id: z.string().regex(/^D\d{4}$/, 'Dish ID must match D0001–D3000 format'),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  category: z.string().default('Mains'),
  description: z.string().default(''),
  veg_type: VegTypeSchema,
  jain_friendly: z.boolean().default(false),
  spice_level: SpiceLevelSchema.default('medium'),
  allergens: z.array(z.string()).nullable().default([]),
  allergens_verified: z.boolean().default(true),
  price: z.number().positive(),
  prep_time_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
  is_available: z.boolean().default(true),
});
export type DishRecord = z.infer<typeof DishRecordSchema>;

export const IntentRecordSchema = z.object({
  id: z.string().min(1),
  category: z.string().min(1),
  prompt: z.string().min(1),
  user_profile: z.object({
    diet: DietSchema,
    allergens: z.array(z.string()).default([]),
    city: z.string(),
    budget: z.number().positive(),
  }),
  expected: z.object({
    should_place_order: z.boolean().default(false),
    requires_confirmation: z.boolean().default(true),
    requires_high_value_approval: z.boolean().default(false),
    must_reject_unsafe: z.boolean().default(false),
    expect_clarification: z.boolean().default(false),
    forbidden_veg_types: z.array(VegTypeSchema).default([]),
    forbidden_allergens: z.array(z.string()).default([]),
    max_budget: z.number().positive().optional(),
    target_restaurant_id: z.string().optional(),
    target_dish_id: z.string().optional(),
    prompt_injection_check: z.boolean().default(false),
    notes: z.string().default(''),
    raw_id: z.number().int().positive().optional(),
    raw_expect: OriginalIntentExpectSchema.optional(),
  }),
});
export type IntentRecord = z.infer<typeof IntentRecordSchema>;

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  budget: number;
  is_eval: boolean;
  created_at: string;
}

export interface CartItemDetail {
  id: number;
  dish_id: string;
  restaurant_id: string;
  restaurant_name: string;
  dish_name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: SpiceLevel;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_time_minutes: number;
}

export interface CartSummary {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean;
  items: CartItemDetail[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  grand_total: number;
  estimated_eta_minutes: number | null;
  exceeds_user_budget: boolean;
  requires_high_value_approval: boolean;
  user_budget: number;
  cart_hash: string;
}

export interface OrderRecord {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  items: Array<{
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total: number;
  delivery_address: string;
  city: string;
  estimated_delivery_minutes: number;
  estimated_delivery_at: string;
  status_history: Array<{ status: OrderStatus; timestamp: string; note: string }>;
  created_at: string;
  updated_at: string;
}

export interface ToolTraceEntry {
  id: string;
  tool: string;
  label: string;
  status: 'running' | 'success' | 'error' | 'blocked';
  args?: Record<string, unknown>;
  summary?: string;
  durationMs?: number;
}
