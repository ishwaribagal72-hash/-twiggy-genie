import type {
  CartSummary,
  ChatMessage,
  ChatPayload,
  Diet,
  Dish,
  OrderPreview,
  OrderRecord,
  PreferenceMemory,
  Restaurant,
  SpiceLevel,
  ToolTraceEntry,
  UserProfile,
} from './types';

// Keep auth token strictly in JS memory — never persisted to localStorage or sessionStorage.
let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  suggestions?: Array<{ id: string; name: string; price: number; spice_level: string; veg_type: string }>;

  constructor(
    message: string,
    status: number,
    code?: string,
    suggestions?: Array<{ id: string; name: string; price: number; spice_level: string; veg_type: string }>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.suggestions = suggestions;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data.error || `Request failed (${res.status})`,
      res.status,
      data.code,
      data.suggestions
    );
  }
  return data as T;
}

export interface MetaResponse {
  cities: string[];
  cuisines: string[];
  counts: { restaurants: number; dishes: number; intents: number };
}

export const api = {
  getMeta: () => request<MetaResponse>('/meta'),

  register: (body: {
    name: string;
    email: string;
    password: string;
    city: string;
    address?: string;
    diet: Diet;
    allergens: string[];
    budget: number;
  }) => request<{ user: UserProfile; token: string }>('/auth/register', { method: 'POST', body: JSON.stringify(body) }),

  login: (body: { email: string; password: string }) =>
    request<{ user: UserProfile; token: string }>('/auth/login', { method: 'POST', body: JSON.stringify(body) }),

  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),

  createEvalToken: (body: { diet: Diet; allergens: string[]; city: string; budget: number }) =>
    request<{ token: string; user: UserProfile }>('/eval/token', { method: 'POST', body: JSON.stringify(body) }),

  getProfile: () => request<{ user: UserProfile; memory: PreferenceMemory }>('/profile'),

  updateProfile: (body: Partial<Pick<UserProfile, 'name' | 'address' | 'city' | 'diet' | 'allergens' | 'budget'>>) =>
    request<{ user: UserProfile }>('/profile', { method: 'PUT', body: JSON.stringify(body) }),

  searchRestaurants: (params: {
    city?: string;
    cuisine?: string;
    q?: string;
    veg_only?: boolean;
    max_price?: number;
    min_rating?: number;
    max_eta?: number;
    open_only?: boolean;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== false) qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ restaurants: Restaurant[] }>(`/restaurants${suffix}`);
  },

  getMenu: (
    restaurantId: string,
    params?: { safe_only?: boolean; max_price?: number; spice_level?: SpiceLevel; q?: string }
  ) => {
    const qs = new URLSearchParams();
    if (params?.safe_only) qs.set('safe_only', 'true');
    if (params?.max_price) qs.set('max_price', String(params.max_price));
    if (params?.spice_level) qs.set('spice_level', params.spice_level);
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ restaurant: Restaurant; dishes: Dish[] }>(`/restaurants/${restaurantId}/menu${suffix}`);
  },

  getPopularDishes: (city?: string) =>
    request<{ dishes: Dish[] }>(`/dishes/popular${city ? `?city=${encodeURIComponent(city)}` : ''}`),

  getCart: () => request<{ cart: CartSummary }>('/cart'),

  addToCart: (dish_id: string, quantity = 1, replace_different_restaurant = false) =>
    request<{ cart: CartSummary }>('/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dish_id, quantity, replace_different_restaurant }),
    }),

  updateCartItem: (dishId: string, quantity: number) =>
    request<{ cart: CartSummary }>(`/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity }),
    }),

  removeCartItem: (dishId: string) =>
    request<{ cart: CartSummary }>(`/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'DELETE',
    }),

  clearCart: () => request<{ cart: CartSummary }>('/cart', { method: 'DELETE' }),

  previewOrder: (high_value_approved = false) =>
    request<OrderPreview>('/orders/preview', {
      method: 'POST',
      body: JSON.stringify({ high_value_approved }),
    }),

  placeOrder: (confirmation_id: string, high_value_approved = false) =>
    request<{ order: OrderRecord }>('/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id, high_value_approved }),
    }),

  getOrders: () => request<{ orders: OrderRecord[] }>('/orders'),

  trackOrder: (orderId: string) => request<{ order: OrderRecord }>(`/orders/${encodeURIComponent(orderId)}`),

  advanceOrder: (orderId: string) =>
    request<{ order: OrderRecord }>(`/orders/${encodeURIComponent(orderId)}/advance`, { method: 'POST' }),

  cancelOrder: (orderId: string, reason?: string) =>
    request<{ order: OrderRecord }>(`/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getChatHistory: () => request<{ messages: ChatMessage[] }>('/chat/history'),

  clearChatHistory: () => request<{ ok: boolean }>('/chat/history', { method: 'DELETE' }),

  sendChatStream: async (
    message: string,
    handlers: {
      onTrace: (trace: ToolTraceEntry) => void;
      onDelta: (chunk: string) => void;
      onPayload: (payload: ChatPayload) => void;
      onDone: (result: { reply: string; toolTraces: ToolTraceEntry[]; payload: ChatPayload }) => void;
      onError: (error: string) => void;
    }
  ) => {
    const res = await fetch('/api/chat?stream=true', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(memoryToken ? { Authorization: `Bearer ${memoryToken}` } : {}),
      },
      body: JSON.stringify({ message }),
    });

    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({ error: `Chat request failed (${res.status})` }));
      handlers.onError(errData.error || 'Chat request failed.');
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIdx: number;
      while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);

        let eventType = 'message';
        let dataRaw = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) eventType = line.slice(6).trim();
          else if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
        }
        if (!dataRaw) continue;
        try {
          const parsed = JSON.parse(dataRaw);
          if (eventType === 'trace') handlers.onTrace(parsed);
          else if (eventType === 'delta') handlers.onDelta(parsed);
          else if (eventType === 'payload') handlers.onPayload(parsed);
          else if (eventType === 'done') handlers.onDone(parsed);
          else if (eventType === 'error') handlers.onError(parsed.error || 'Agent error.');
        } catch {
          // Skip malformed SSE chunk
        }
      }
    }
  },
};
