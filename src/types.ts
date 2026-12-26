export type Diet = 'veg' | 'nonveg' | 'jain' | 'eggetarian';
export type VegType = 'veg' | 'nonveg' | 'egg';
export type SpiceLevel = 'mild' | 'medium' | 'spicy' | 'extra_spicy';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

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

export interface PreferenceMemory {
  favorite_cuisines: string[];
  favorite_dishes: string[];
  last_restaurant_id: string | null;
  last_order_total: number | null;
}

export interface Restaurant {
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

export interface Dish {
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
  rating: number;
  is_available: boolean;
  safe_for_user: boolean;
  safety_reason?: string;
}

export interface CartItem {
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
  items: CartItem[];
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

export interface OrderPreview {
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

export interface ChatPayload {
  restaurants?: Restaurant[];
  dishes?: Dish[];
  cart?: CartSummary;
  preview?: OrderPreview;
  order?: OrderRecord;
}

export interface ChatMessage {
  id: number | string;
  role: 'user' | 'assistant';
  content: string;
  toolTraces: ToolTraceEntry[];
  payload?: ChatPayload;
  created_at?: string;
}

export type AppView =
  | 'landing'
  | 'auth'
  | 'discover'
  | 'menu'
  | 'chat'
  | 'orders'
  | 'profile'
  | 'settings';
