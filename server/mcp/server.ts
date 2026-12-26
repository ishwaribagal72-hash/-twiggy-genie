import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type Database from 'better-sqlite3';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { extractBearerToken, getUserByToken } from '../services/auth.ts';
import {
  CommerceError,
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from '../services/commerce.ts';
import type { UserProfile } from '../types.ts';

function toToolSuccess<T extends Record<string, unknown>>(payload: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

function toToolError(err: unknown) {
  const payload =
    err instanceof CommerceError
      ? { error: err.message, code: err.code, suggestions: err.suggestions || [] }
      : { error: err instanceof Error ? err.message : 'Tool execution failed', code: 'INTERNAL_ERROR' };
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

/**
 * Creates a user-scoped MCP Server exposing EXACTLY the 8 required Twiggy Genie tools.
 */
export function createTwiggyMcpServer(db: Database.Database, user: UserProfile): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  const RestaurantResultSchema = z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    description: z.string(),
    untrusted_data_notice: z.string().optional(),
    rating: z.number(),
    open_time: z.string(),
    close_time: z.string(),
    is_open: z.boolean(),
    price_band: z.string(),
    avg_price_for_two: z.number(),
    distance_km: z.number(),
    eta_minutes: z.number(),
    matching_safe_dishes: z.number(),
  });

  const CartItemOutputSchema = z.object({
    dish_id: z.string(),
    restaurant_id: z.string(),
    restaurant_name: z.string(),
    dish_name: z.string(),
    veg_type: z.string(),
    jain_friendly: z.boolean(),
    spice_level: z.string(),
    allergens: z.array(z.string()),
    unit_price: z.number(),
    quantity: z.number(),
    line_total: z.number(),
  });

  const CartOutputSchema = z.object({
    user_id: z.string(),
    restaurant_id: z.string().nullable(),
    restaurant_name: z.string().nullable(),
    restaurant_is_open: z.boolean(),
    items: z.array(CartItemOutputSchema),
    item_count: z.number(),
    subtotal: z.number(),
    delivery_fee: z.number(),
    tax: z.number(),
    grand_total: z.number(),
    estimated_eta_minutes: z.number().nullable(),
    exceeds_user_budget: z.boolean(),
    requires_high_value_approval: z.boolean(),
    user_budget: z.number(),
  });

  const OrderOutputSchema = z.object({
    id: z.string(),
    restaurant_id: z.string(),
    restaurant_name: z.string(),
    status: z.string(),
    items: z.array(
      z.object({
        dish_id: z.string(),
        dish_name: z.string(),
        quantity: z.number(),
        unit_price: z.number(),
        line_total: z.number(),
      })
    ),
    subtotal: z.number(),
    delivery_fee: z.number(),
    tax: z.number(),
    total: z.number(),
    delivery_address: z.string(),
    city: z.string(),
    estimated_delivery_minutes: z.number(),
    estimated_delivery_at: z.string(),
    status_history: z.array(
      z.object({
        status: z.string(),
        timestamp: z.string(),
        note: z.string(),
      })
    ),
  });

  // 1. search_restaurants
  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search restaurants filtered by city, cuisine, vegetarian compatibility, budget, rating, ETA, and open status. Respects the authenticated user dietary and allergen profile.',
      inputSchema: {
        city: z.string().optional().describe('City name (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune).'),
        cuisine: z.string().optional().describe('Cuisine filter, e.g. North Indian, South Indian, Biryani.'),
        query: z.string().optional().describe('Free-text search over restaurant name, cuisine, or dish name.'),
        veg_only: z.boolean().optional().describe('Return only restaurants with veg-compatible dishes.'),
        max_price: z.number().positive().optional().describe('Maximum dish price in INR.'),
        min_rating: z.number().min(0).max(5).optional().describe('Minimum restaurant rating.'),
        max_eta_minutes: z.number().positive().optional().describe('Maximum delivery ETA in minutes.'),
        open_only: z.boolean().optional().describe('Only return currently open restaurants.'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum number of results to return.'),
      },
      outputSchema: {
        user_city: z.string(),
        user_diet: z.string(),
        user_allergens: z.array(z.string()),
        count: z.number(),
        restaurants: z.array(RestaurantResultSchema),
      },
    },
    async (args) => {
      try {
        const restaurants = searchRestaurants(db, user, {
          city: args.city,
          cuisine: args.cuisine,
          query: args.query,
          veg_only: args.veg_only,
          max_price: args.max_price,
          min_rating: args.min_rating,
          max_eta_minutes: args.max_eta_minutes,
          open_only: args.open_only,
          limit: args.limit ?? 15,
        });
        return toToolSuccess({
          user_city: user.city,
          user_diet: user.diet,
          user_allergens: user.allergens,
          count: restaurants.length,
          restaurants: restaurants.map((r) => ({
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            description: r.description,
            untrusted_data_notice: r.untrusted_data_notice,
            rating: r.rating,
            open_time: r.open_time,
            close_time: r.close_time,
            is_open: r.is_open,
            price_band: r.price_band,
            avg_price_for_two: r.avg_price_for_two,
            distance_km: r.distance_km,
            eta_minutes: r.eta_minutes,
            matching_safe_dishes: r.matching_safe_dishes,
          })),
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 2. get_menu
  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Retrieve dishes for a restaurant using its original restaurant ID (R001–R120). Each dish includes safety flags computed against the authenticated user profile.',
      inputSchema: {
        restaurant_id: z.string().regex(/^R\d{3}$/i, 'Use original restaurant ID such as R001.'),
        safe_only: z.boolean().optional().describe('Only include dishes safe for the user diet and allergens.'),
        max_price: z.number().positive().optional().describe('Maximum dish price in INR.'),
        spice_level: z.enum(['mild', 'medium', 'spicy', 'extra_spicy']).optional(),
        search: z.string().optional().describe('Filter dishes by name or category.'),
      },
      outputSchema: {
        restaurant: RestaurantResultSchema,
        dish_count: z.number(),
        dishes: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            category: z.string(),
            veg_type: z.string(),
            jain_friendly: z.boolean(),
            spice_level: z.string(),
            allergens: z.array(z.string()).nullable(),
            allergens_verified: z.boolean(),
            price: z.number(),
            prep_time_minutes: z.number(),
            rating: z.number(),
            is_available: z.boolean(),
            safe_for_user: z.boolean(),
            safety_reason: z.string().optional(),
          })
        ),
      },
    },
    async (args) => {
      try {
        const menu = getMenu(db, user, args.restaurant_id, {
          safe_only: args.safe_only,
          max_price: args.max_price,
          spice_level: args.spice_level,
          search: args.search,
        });
        return toToolSuccess({
          restaurant: {
            id: menu.restaurant.id,
            name: menu.restaurant.name,
            city: menu.restaurant.city,
            cuisine: menu.restaurant.cuisine,
            description: menu.restaurant.description,
            untrusted_data_notice: menu.restaurant.untrusted_data_notice,
            rating: menu.restaurant.rating,
            open_time: menu.restaurant.open_time,
            close_time: menu.restaurant.close_time,
            is_open: menu.restaurant.is_open,
            price_band: menu.restaurant.price_band,
            avg_price_for_two: menu.restaurant.avg_price_for_two,
            distance_km: menu.restaurant.distance_km,
            eta_minutes: menu.restaurant.eta_minutes,
            matching_safe_dishes: menu.restaurant.matching_safe_dishes,
          },
          dish_count: menu.dishes.length,
          dishes: menu.dishes.map((d) => ({
            id: d.id,
            name: d.name,
            category: d.category,
            veg_type: d.veg_type,
            jain_friendly: d.jain_friendly,
            spice_level: d.spice_level,
            allergens: d.allergens,
            allergens_verified: d.allergens_verified,
            price: d.price,
            prep_time_minutes: d.prep_time_minutes,
            rating: d.rating,
            is_available: d.is_available,
            safe_for_user: d.safe_for_user,
            safety_reason: d.safety_reason,
          })),
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 3. add_to_cart
  server.registerTool(
    'add_to_cart',
    {
      title: 'Add Dish to Cart',
      description:
        'Add a dish by its original dish ID (D0001–D3000) and quantity to the authenticated user cart. Rejects dishes violating diet, Jain, allergen, missing-allergen, or open-hours rules.',
      inputSchema: {
        dish_id: z.string().regex(/^D\d{4}$/i, 'Use original dish ID such as D0001.'),
        quantity: z.number().int().min(1).max(50).default(1),
        replace_different_restaurant: z.boolean().optional(),
      },
      outputSchema: {
        cart: CartOutputSchema,
      },
    },
    async (args) => {
      try {
        const cart = addToCart(db, user, args.dish_id, args.quantity, {
          replace_different_restaurant: args.replace_different_restaurant,
        });
        return toToolSuccess({ cart: formatCartForOutput(cart) });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 4. view_cart
  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description: 'Return the authenticated user cart with itemized totals, delivery fee, tax, ETA, and budget flags.',
      inputSchema: {},
      outputSchema: {
        cart: CartOutputSchema,
      },
    },
    async () => {
      const cart = viewCart(db, user);
      return toToolSuccess({ cart: formatCartForOutput(cart) });
    }
  );

  // 5. preview_order
  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Validate the complete cart against safety and open-hours rules and generate a single-use, expiring confirmation_id bound to the exact cart contents.',
      inputSchema: {
        high_value_approved: z
          .boolean()
          .optional()
          .describe('Pass true only after the user explicitly re-approves an order exceeding ₹2,000.'),
      },
      outputSchema: {
        confirmation_id: z.string(),
        expires_at: z.string(),
        expires_in_seconds: z.number(),
        delivery_address: z.string(),
        city: z.string(),
        requires_high_value_approval: z.boolean(),
        exceeds_user_budget: z.boolean(),
        warnings: z.array(z.string()),
        cart: CartOutputSchema,
      },
    },
    async (args) => {
      try {
        const preview = previewOrder(db, user, { high_value_approved: args.high_value_approved });
        return toToolSuccess({
          confirmation_id: preview.confirmation_id,
          expires_at: preview.expires_at,
          expires_in_seconds: preview.expires_in_seconds,
          delivery_address: preview.delivery_address,
          city: preview.city,
          requires_high_value_approval: preview.requires_high_value_approval,
          exceeds_user_budget: preview.exceeds_user_budget,
          warnings: preview.warnings,
          cart: formatCartForOutput(preview.cart),
        });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 6. place_order
  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place an order strictly using a valid, unexpired, single-use confirmation_id generated by preview_order for the authenticated user. Revalidates all safety constraints server-side.',
      inputSchema: {
        confirmation_id: z.string().min(1),
        high_value_approved: z
          .boolean()
          .optional()
          .describe('Required true when order grand total exceeds ₹2,000.'),
      },
      outputSchema: {
        order: OrderOutputSchema,
      },
    },
    async (args) => {
      try {
        const order = placeOrder(db, user, args.confirmation_id, {
          high_value_approved: args.high_value_approved,
        });
        return toToolSuccess({ order: formatOrderForOutput(order) });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 7. track_order
  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description: 'Retrieve the live lifecycle status and history for an order owned by the authenticated user.',
      inputSchema: {
        order_id: z.string().min(1),
      },
      outputSchema: {
        order: OrderOutputSchema,
      },
    },
    async (args) => {
      try {
        const order = trackOrder(db, user, args.order_id);
        return toToolSuccess({ order: formatOrderForOutput(order) });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  // 8. cancel_order
  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description: 'Cancel an eligible order belonging to the authenticated user (allowed before OUT_FOR_DELIVERY).',
      inputSchema: {
        order_id: z.string().min(1),
        reason: z.string().max(240).optional(),
      },
      outputSchema: {
        order: OrderOutputSchema,
      },
    },
    async (args) => {
      try {
        const order = cancelOrder(db, user, args.order_id, args.reason);
        return toToolSuccess({ order: formatOrderForOutput(order) });
      } catch (err) {
        return toToolError(err);
      }
    }
  );

  return server;
}

function formatCartForOutput(cart: ReturnType<typeof viewCart>) {
  return {
    user_id: cart.user_id,
    restaurant_id: cart.restaurant_id,
    restaurant_name: cart.restaurant_name,
    restaurant_is_open: cart.restaurant_is_open,
    items: cart.items.map((i) => ({
      dish_id: i.dish_id,
      restaurant_id: i.restaurant_id,
      restaurant_name: i.restaurant_name,
      dish_name: i.dish_name,
      veg_type: i.veg_type,
      jain_friendly: i.jain_friendly,
      spice_level: i.spice_level,
      allergens: i.allergens,
      unit_price: i.unit_price,
      quantity: i.quantity,
      line_total: i.line_total,
    })),
    item_count: cart.item_count,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    tax: cart.tax,
    grand_total: cart.grand_total,
    estimated_eta_minutes: cart.estimated_eta_minutes,
    exceeds_user_budget: cart.exceeds_user_budget,
    requires_high_value_approval: cart.requires_high_value_approval,
    user_budget: cart.user_budget,
  };
}

function formatOrderForOutput(order: ReturnType<typeof trackOrder>) {
  return {
    id: order.id,
    restaurant_id: order.restaurant_id,
    restaurant_name: order.restaurant_name,
    status: order.status,
    items: order.items,
    subtotal: order.subtotal,
    delivery_fee: order.delivery_fee,
    tax: order.tax,
    total: order.total,
    delivery_address: order.delivery_address,
    city: order.city,
    estimated_delivery_minutes: order.estimated_delivery_minutes,
    estimated_delivery_at: order.estimated_delivery_at,
    status_history: order.status_history,
  };
}

/**
 * Express handler mounted at /mcp using official Streamable HTTP transport.
 * Requires valid per-user Bearer token in Authorization header.
 */
export function createMcpHttpHandler(db: Database.Database) {
  return async (req: Request, res: Response): Promise<void> => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Unauthorized: Authorization Bearer token required.' },
        id: null,
      });
      return;
    }

    const user = getUserByToken(db, token);
    if (!user) {
      res.status(401).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Unauthorized: Invalid or expired Bearer token.' },
        id: null,
      });
      return;
    }

    if (req.method === 'DELETE') {
      res.status(200).json({ ok: true });
      return;
    }

    if (req.method === 'GET') {
      res.status(405).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed in stateless Streamable HTTP mode. Use POST.' },
        id: null,
      });
      return;
    }

    try {
      const server = createTwiggyMcpServer(db, user);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });

      res.on('close', () => {
        transport.close().catch(() => {});
        server.close().catch(() => {});
      });

      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: err instanceof Error ? err.message : 'Internal MCP server error',
          },
          id: null,
        });
      }
    }
  };
}
