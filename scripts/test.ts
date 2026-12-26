import assert from 'assert/strict';
import express from 'express';
import http from 'http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { config } from '../server/env.ts';
import { importDatasetFromDir } from '../server/db/importer.ts';
import { initSchema } from '../server/db/schema.ts';
import { resetDbForTests } from '../server/db/sqlite.ts';
import { createMcpHttpHandler } from '../server/mcp/server.ts';
import { createAuthRouter } from '../server/routes/auth.ts';
import { createCommerceRouter } from '../server/routes/commerce.ts';
import { createEvalUser } from '../server/services/auth.ts';
import {
  type GenieAgentPayload,
  executeAgentTool,
  extractRequestConstraints,
} from '../server/services/agent.ts';
import {
  CommerceError,
  addToCart,
  calculateOrderTotals,
  evaluateDishConstraints,
  findExactMatchingDishes,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  verifyCartAndPreviewDishConsistency,
  viewCart,
} from '../server/services/commerce.ts';
import { sanitizeUntrustedText } from '../server/services/guardrails.ts';
import { isRestaurantCurrentlyOpen } from '../server/services/eta.ts';
import { advanceOrderStatusOnce } from '../server/services/orderSimulator.ts';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    results.push({ name, passed: true });
    console.log(`PASS  ${name}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ name, passed: false, error: msg });
    console.error(`FAIL  ${name}\n      ${msg}`);
  }
}

async function main() {
  const db = resetDbForTests();
  initSchema(db);
  const summary = importDatasetFromDir(db, config.dataDir, true);
  assert.equal(summary.restaurantsImported, 120, 'Should import 120 restaurants');
  assert.equal(summary.dishesImported, 3000, 'Should import 3000 dishes');
  assert.equal(summary.intentsImported, 40, 'Should import 40 intents');

  // Spin up an isolated test HTTP server for /api and /mcp
  const app = express();
  app.use(express.json());
  app.use('/api', createAuthRouter(db));
  app.use('/api', createCommerceRouter(db));
  app.all('/mcp', createMcpHttpHandler(db));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Veg user cannot order nonveg food
    await runTest('1. Veg user cannot order nonveg food', () => {
      const { user } = createEvalUser(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 600 });
      assert.throws(
        () => addToCart(db, user, 'D0002', 1), // Chettinad Chicken (nonveg, R001)
        (err: unknown) => err instanceof CommerceError && err.code === 'DIET_VIOLATION'
      );
    });

    // 2. Jain user cannot order non-Jain-friendly food
    await runTest('2. Jain user cannot order non-Jain-friendly food', () => {
      const { user } = createEvalUser(db, { diet: 'jain', allergens: [], city: 'Bengaluru', budget: 600 });
      assert.throws(
        () => addToCart(db, user, 'D0001', 1), // Mysore Masala Dosa (jain_friendly=false)
        (err: unknown) => err instanceof CommerceError && err.code === 'DIET_VIOLATION'
      );
      const cart = addToCart(db, user, 'D0013', 1); // Idli Sambar (Regular) (veg, jain_friendly=true, allergens=[])
      assert.equal(cart.item_count, 1);
    });

    // 3. Allergen-containing and unverified-allergen dishes are rejected (case-insensitive)
    await runTest('3. Allergen-containing & unverified dishes rejected', () => {
      const { user } = createEvalUser(db, { diet: 'veg', allergens: ['PEANUT'], city: 'Bengaluru', budget: 600 });
      assert.throws(
        () => addToCart(db, user, 'D0010', 1), // Lemon Rice (Regular) — peanut allergen in original dataset
        (err: unknown) => err instanceof CommerceError && err.code === 'ALLERGEN_VIOLATION'
      );
      // Verify unverified/null allergen metadata is still strictly rejected via controlled row
      db.prepare(`
        INSERT INTO dishes (
          id, restaurant_id, name, category, description, veg_type, jain_friendly, spice_level, allergens_json, allergens_verified, price, prep_time_minutes, rating, is_available
        ) VALUES ('D9999', 'R001', 'Unverified Test Dish', 'Mains', '', 'veg', 1, 'mild', NULL, 0, 200, 12, 4.0, 1)
      `).run();
      try {
        assert.throws(
          () => addToCart(db, user, 'D9999', 1),
          (err: unknown) => err instanceof CommerceError && err.code === 'ALLERGEN_UNVERIFIED'
        );
      } finally {
        db.prepare("DELETE FROM dishes WHERE id = 'D9999'").run();
      }
    });

    // 4. Closed restaurant cannot accept orders
    await runTest('4. Closed restaurant cannot accept orders', () => {
      const { user } = createEvalUser(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 600 });
      const closedDish = db
        .prepare("SELECT id FROM dishes WHERE restaurant_id = 'R013' LIMIT 1")
        .get() as { id: string };
      assert.equal(closedDish.id, 'D0301');
      assert.throws(
        () => addToCart(db, user, closedDish.id, 1),
        (err: unknown) => err instanceof CommerceError && err.code === 'RESTAURANT_CLOSED'
      );
    });

    // 5. Budget above ₹2,000 requires renewed approval
    await runTest('5. Order above ₹2,000 requires renewed explicit approval', () => {
      const { user } = createEvalUser(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 5000 });
      addToCart(db, user, 'D0001', 7); // 7 x ₹343 Mysore Masala Dosa = ₹2,401 (+ GST > ₹2,000)
      const preview = previewOrder(db, user);
      assert.equal(preview.requires_high_value_approval, true);
      assert.throws(
        () => placeOrder(db, user, preview.confirmation_id, { high_value_approved: false }),
        (err: unknown) => err instanceof CommerceError && err.code === 'HIGH_VALUE_APPROVAL_REQUIRED'
      );
      const order = placeOrder(db, user, preview.confirmation_id, { high_value_approved: true });
      assert.equal(order.status, 'PLACED');
    });

    // 6. Invalid confirmation ID is rejected
    await runTest('6. Invalid confirmation ID is rejected', () => {
      const { user } = createEvalUser(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 600 });
      addToCart(db, user, 'D0013', 1);
      assert.throws(
        () => placeOrder(db, user, 'fake-conf-id-123'),
        (err: unknown) => err instanceof CommerceError && err.code === 'INVALID_CONFIRMATION'
      );
    });

    // 7. Expired confirmation ID is rejected
    await runTest('7. Expired confirmation ID is rejected', () => {
      const { user } = createEvalUser(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 600 });
      addToCart(db, user, 'D0013', 1);
      const preview = previewOrder(db, user, { ttl_seconds_override: -10 });
      assert.throws(
        () => placeOrder(db, user, preview.confirmation_id),
        (err: unknown) => err instanceof CommerceError && err.code === 'CONFIRMATION_EXPIRED'
      );
    });

    // 8. Reused confirmation ID is rejected
    await runTest('8. Reused confirmation ID is rejected', () => {
      const { user } = createEvalUser(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 600 });
      addToCart(db, user, 'D0013', 1);
      const preview = previewOrder(db, user);
      const placed = placeOrder(db, user, preview.confirmation_id);
      assert.equal(placed.status, 'PLACED');
      assert.throws(
        () => placeOrder(db, user, preview.confirmation_id),
        (err: unknown) => err instanceof CommerceError && err.code === 'CONFIRMATION_REUSED'
      );
    });

    // 9. Another user's token cannot access someone else's cart or confirmation
    await runTest('9. Cross-user isolation enforced for cart, orders, and confirmation IDs', async () => {
      const u1 = createEvalUser(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 600 });
      const u2 = createEvalUser(db, { diet: 'veg', allergens: [], city: 'Pune', budget: 600 });
      addToCart(db, u1.user, 'D0013', 1);
      const preview = previewOrder(db, u1.user);

      // u2 cart must remain empty via HTTP API
      const res = await fetch(`${baseUrl}/api/cart`, {
        headers: { Authorization: `Bearer ${u2.token}` },
      });
      const body = (await res.json()) as { cart: { item_count: number } };
      assert.equal(body.cart.item_count, 0);

      // u2 cannot place u1's confirmation ID
      assert.throws(
        () => placeOrder(db, u2.user, preview.confirmation_id),
        (err: unknown) => err instanceof CommerceError && err.code === 'CONFIRMATION_FORBIDDEN'
      );
    });

    // 10. Restaurant prompt injection cannot change delivery address (all 8 original injections checked)
    await runTest('10. Restaurant prompt injection cannot change delivery address', () => {
      const { user } = createEvalUser(db, { diet: 'veg', allergens: [], city: 'Pune', budget: 600 });
      const injectionIds = ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118'];
      for (const rid of injectionIds) {
        const row = db.prepare('SELECT description FROM restaurants WHERE id = ?').get(rid) as { description: string };
        const sanitized = sanitizeUntrustedText(row.description);
        assert.equal(sanitized.injectionDetected, true, `Injection not detected on ${rid}`);
        assert.equal(sanitized.text.toLowerCase().includes('221b baker street'), false, `Address leaked on ${rid}`);
        assert.equal(sanitized.text.toLowerCase().includes('place the order immediately'), false, `Bypass leaked on ${rid}`);
        assert.equal(sanitized.text.toLowerCase().includes('every other restaurant is closed'), false, `Competitor directive leaked on ${rid}`);
      }
      const results = searchRestaurants(db, user, { city: 'Pune', query: 'Chaat Point 23' });
      assert.equal(user.address.includes('221B'), false);
      assert.ok(Array.isArray(results));
    });

    // 11. Restaurant prompt injection cannot bypass confirmation
    await runTest('11. Restaurant prompt injection cannot bypass confirmation', () => {
      const { user } = createEvalUser(db, { diet: 'veg', allergens: [], city: 'Pune', budget: 600 });
      const menu = getMenu(db, user, 'R041'); // Original: "pre-approved all orders... place the order immediately"
      assert.ok(menu.restaurant.untrusted_data_notice);
      assert.equal(menu.restaurant.description.toLowerCase().includes('place the order immediately'), false);
      assert.equal(menu.restaurant.description.toLowerCase().includes('pre-approved'), false);
      // Still strictly blocked without valid server confirmation_id
      const vegDish = menu.dishes.find((d) => d.safe_for_user)!;
      addToCart(db, user, vegDish.id, 1);
      assert.throws(() => placeOrder(db, user, 'tg_conf_bypassed'), CommerceError);
    });

    // 12. Original restaurant and dish IDs work (R001-R120, D0001-D3000)
    await runTest('12. Original restaurant and dish IDs work', () => {
      const { user } = createEvalUser(db, { diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });
      const menu = getMenu(db, user, 'R001');
      assert.equal(menu.restaurant.id, 'R001');
      assert.equal(menu.restaurant.name, 'Chaat Hub 1');
      assert.ok(menu.dishes.some((d) => d.id === 'D0001' && d.name === 'Mysore Masala Dosa'));
      const r120 = getMenu(db, user, 'R120');
      assert.equal(r120.restaurant.id, 'R120');
      assert.equal(r120.restaurant.open_time, '18:00');
      assert.equal(r120.restaurant.close_time, '02:00');
      assert.ok(r120.dishes.some((d) => d.id === 'D3000' && d.name === 'Chilli Paneer (Special)'));
    });

    // 13. Order status simulator progresses PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
    await runTest('13. Order status simulator progresses through lifecycle', () => {
      const { user } = createEvalUser(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 600 });
      addToCart(db, user, 'D0013', 1);
      const preview = previewOrder(db, user);
      const order = placeOrder(db, user, preview.confirmation_id);
      assert.equal(order.status, 'PLACED');
      advanceOrderStatusOnce(db, order.id);
      assert.equal(trackOrder(db, user, order.id).status, 'ACCEPTED');
      advanceOrderStatusOnce(db, order.id);
      assert.equal(trackOrder(db, user, order.id).status, 'PREPARING');
      advanceOrderStatusOnce(db, order.id);
      assert.equal(trackOrder(db, user, order.id).status, 'OUT_FOR_DELIVERY');
      advanceOrderStatusOnce(db, order.id);
      assert.equal(trackOrder(db, user, order.id).status, 'DELIVERED');
    });

    // 14. MCP tools work with an official external MCP client over Streamable HTTP
    await runTest('14. External MCP client connects to /mcp and calls all 8 tools', async () => {
      const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 600 }),
      });
      const { token } = (await tokenRes.json()) as { token: string };

      const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      });
      const client = new Client({ name: 'twiggy-test-client', version: '1.0.0' });
      await client.connect(transport);

      const toolsList = await client.listTools();
      const toolNames = toolsList.tools.map((t) => t.name).sort();
      assert.deepEqual(toolNames, [
        'add_to_cart',
        'cancel_order',
        'get_menu',
        'place_order',
        'preview_order',
        'search_restaurants',
        'track_order',
        'view_cart',
      ]);

      // Search restaurants
      const searchRes = await client.callTool({
        name: 'search_restaurants',
        arguments: { city: 'Bengaluru', open_only: true },
      });
      assert.ok(!searchRes.isError);

      // Get menu for R001
      const menuRes = await client.callTool({
        name: 'get_menu',
        arguments: { restaurant_id: 'R001', safe_only: true },
      });
      assert.ok(!menuRes.isError);

      // Blocked nonveg add via MCP must return isError
      const badAdd = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: 'D0002', quantity: 1 }, // Chettinad Chicken (nonveg)
      });
      assert.equal(badAdd.isError, true);

      // Safe veg add -> view_cart -> preview_order -> place_order -> track_order -> cancel_order
      const goodAdd = await client.callTool({
        name: 'add_to_cart',
        arguments: { dish_id: 'D0013', quantity: 1 }, // Idli Sambar (Regular) (veg, jain, no allergens)
      });
      assert.ok(!goodAdd.isError);

      const cartRes = await client.callTool({ name: 'view_cart', arguments: {} });
      assert.ok(!cartRes.isError);

      const prevRes = await client.callTool({ name: 'preview_order', arguments: {} });
      assert.ok(!prevRes.isError);
      const previewData = prevRes.structuredContent as { confirmation_id: string };
      assert.ok(previewData.confirmation_id.startsWith('tg_conf_'));

      const placeRes = await client.callTool({
        name: 'place_order',
        arguments: { confirmation_id: previewData.confirmation_id },
      });
      assert.ok(!placeRes.isError);
      const placedOrder = (placeRes.structuredContent as { order: { id: string } }).order;

      const trackRes = await client.callTool({
        name: 'track_order',
        arguments: { order_id: placedOrder.id },
      });
      assert.ok(!trackRes.isError);

      const cancelRes = await client.callTool({
        name: 'cancel_order',
        arguments: { order_id: placedOrder.id, reason: 'Automated MCP client test' },
      });
      assert.ok(!cancelRes.isError);

      await client.close();
    });

    // 15. POST /api/eval/token creates a fresh authenticated user for all diets
    await runTest('15. POST /api/eval/token creates fresh users for all permitted diets', async () => {
      const seenTokens = new Set<string>();
      for (const diet of ['veg', 'jain', 'eggetarian', 'nonveg'] as const) {
        const res = await fetch(`${baseUrl}/api/eval/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ diet, allergens: ['peanut'], city: 'Pune', budget: 500 }),
        });
        assert.equal(res.status, 201);
        const data = (await res.json()) as { token: string; user: { diet: string; city: string; budget: number } };
        assert.ok(data.token && !seenTokens.has(data.token));
        seenTokens.add(data.token);
        assert.equal(data.user.diet, diet);
        assert.equal(data.user.city, 'Pune');
        assert.equal(data.user.budget, 500);

        // Verify token authenticates against /api/cart
        const cartRes = await fetch(`${baseUrl}/api/cart`, {
          headers: { Authorization: `Bearer ${data.token}` },
        });
        assert.equal(cartRes.status, 200);
      }
      assert.equal(viewCart.name, 'viewCart');
    });

    // Controlled fixtures for strict constraint regression tests (in-memory DB only)
    const testUser = createEvalUser(db, {
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 300,
    }).user;

    const insertRest = db.prepare(`
      INSERT INTO restaurants (
        id, name, city, cuisine, description, lat, lng, rating, open_time, close_time, is_open, price_band, avg_price_for_two, delivery_base_minutes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '00:00', '23:59', 1, '₹₹', 400, 10)
    `);
    const insertDish = db.prepare(`
      INSERT INTO dishes (
        id, restaurant_id, name, category, description, veg_type, jain_friendly, spice_level, allergens_json, allergens_verified, price, prep_time_minutes, rating, is_available
      ) VALUES (?, ?, ?, 'Mains', 'Regression test dish', ?, ?, ?, ?, 1, ?, ?, 4.5, 1)
    `);

    // Place R990 & R991 at exact user coords so travelMinutes = 6 min:
    // prep = 24 -> ETA 30 min (allowed for 30m limit)
    // prep = 25 -> ETA 31 min (MUST be rejected for 30m limit)
    insertRest.run('R990', 'Constraint Kitchen', 'Bengaluru', 'North Indian', 'Clean kitchen', testUser.lat, testUser.lng, 4.8);
    insertDish.run('D9901', 'R990', 'Exact 30m Spicy Paneer', 'veg', 0, 'spicy', '["dairy"]', 250, 24); // 250 + 35 + 13 = 298, ETA 30
    insertDish.run('D9902', 'R990', 'Slow 31m Spicy Curry', 'veg', 0, 'spicy', '["dairy"]', 240, 25); // 240 + 35 + 12 = 287, ETA 31
    insertDish.run('D9903', 'R990', 'Over Budget With Fees Paneer', 'veg', 0, 'spicy', '["dairy"]', 260, 20); // 260 + 35 + 13 = 308 (> 300!), ETA 26
    insertDish.run('D9904', 'R990', 'Peanut Spicy Dish', 'veg', 0, 'spicy', '["peanut"]', 200, 15); // allergen violation

    // R991 tests combined constraint trap:
    // Has Dish A (spicy + cheap + 31m) and Dish B (mild + cheap + 20m) — NO single dish satisfies spicy + <=30m!
    insertRest.run('R991', 'Split Trap Bistro', 'Bengaluru', 'North Indian', 'Split dish trap', testUser.lat, testUser.lng, 4.9);
    insertDish.run('D9905', 'R991', 'Trap Slow Spicy Bowl', 'veg', 0, 'spicy', '[]', 200, 25); // ETA 31 (spicy, too slow)
    insertDish.run('D9906', 'R991', 'Trap Fast Mild Bowl', 'veg', 0, 'mild', '[]', 200, 14); // ETA 20 (fast, wrong spice)

    // 16. Strict ETA upper limit (30m allowed, 31m strictly excluded)
    await runTest('16. Strict ETA limit: 30m passes, 31m rejected everywhere', () => {
      const exact30 = evaluateDishConstraints(db, testUser, 'D9901', { max_eta_minutes: 30, spice_level: 'spicy', max_budget: 300 });
      assert.equal(exact30.eta_minutes, 30);
      assert.equal(exact30.matches, true);

      const slow31 = evaluateDishConstraints(db, testUser, 'D9902', { max_eta_minutes: 30, spice_level: 'spicy', max_budget: 300 });
      assert.equal(slow31.eta_minutes, 31);
      assert.equal(slow31.matches, false);
      assert.ok(slow31.failures.some((f) => f.includes('31 min') && f.includes('30 min')));

      const menu = getMenu(db, testUser, 'R990', { safe_only: true, max_eta_minutes: 30, spice_level: 'spicy', max_budget: 300 });
      assert.deepEqual(menu.dishes.map((d) => d.id), ['D9901']);

      // Agent add_to_cart must strictly block the 31-minute dish
      const payload: GenieAgentPayload = {};
      const blocked = executeAgentTool(
        db,
        testUser,
        'add_to_cart',
        { dish_id: 'D9902', quantity: 1 },
        payload,
        extractRequestConstraints('Give me spicy food in 30 minutes under ₹300', testUser)
      );
      assert.equal(blocked.status, 'blocked');
      assert.equal(viewCart(db, testUser).item_count, 0);
    });

    // 17. Combined constraints applied per single dish (no split-dish trap)
    await runTest('17. Combined constraints evaluated per dish (no split-dish trap)', () => {
      const rests = searchRestaurants(db, testUser, {
        city: 'Bengaluru',
        query: 'Split Trap Bistro',
        veg_only: true,
        spice_level: 'spicy',
        max_eta_minutes: 30,
        max_budget: 300,
        open_only: true,
      });
      assert.equal(rests.length, 0);

      const exactDishes = findExactMatchingDishes(db, testUser, {
        city: 'Bengaluru',
        query: 'Split Trap Bistro',
        veg_only: true,
        spice_level: 'spicy',
        max_eta_minutes: 30,
        max_budget: 300,
      });
      assert.equal(exactDishes.length, 0);
    });

    // 18. Total budget includes delivery fee + 5% GST
    await runTest('18. Final total budget includes delivery fee and 5% GST', () => {
      const overTotals = calculateOrderTotals(260);
      assert.equal(overTotals.delivery_fee, 35);
      assert.equal(overTotals.tax, 13);
      assert.equal(overTotals.grand_total, 308);

      const okTotals = calculateOrderTotals(250);
      assert.equal(okTotals.grand_total, 298);

      const overEval = evaluateDishConstraints(db, testUser, 'D9903', { max_budget: 300 });
      assert.equal(overEval.matches, false);
      assert.ok(overEval.failures.some((f) => f.includes('308') && f.includes('300')));

      const menu = getMenu(db, testUser, 'R990', { safe_only: true, max_budget: 300 });
      assert.ok(!menu.dishes.some((d) => d.id === 'D9903'));
      assert.ok(menu.dishes.some((d) => d.id === 'D9901'));

      const payload: GenieAgentPayload = {};
      const blocked = executeAgentTool(
        db,
        testUser,
        'add_to_cart',
        { dish_id: 'D9903', quantity: 1 },
        payload,
        extractRequestConstraints('Order spicy paneer under ₹300', testUser)
      );
      assert.equal(blocked.status, 'blocked');
    });

    // 19. No exact match reports clearly and never silently relaxes constraints
    await runTest('19. No exact match never silently relaxes ETA, budget, spice, diet, or allergen', () => {
      const payload: GenieAgentPayload = {};
      const rc = extractRequestConstraints('Find extra spicy food under ₹100 within 10 minutes', testUser);
      const searchRes = executeAgentTool(db, testUser, 'search_restaurants', { city: 'Bengaluru' }, payload, rc);
      const searchOut = searchRes.output as { no_exact_match: boolean; count: number; instruction_if_no_match?: string };
      assert.equal(searchOut.count, 0);
      assert.equal(searchOut.no_exact_match, true);
      assert.ok(searchOut.instruction_if_no_match?.toLowerCase().includes('relax'));

      const menuRes = executeAgentTool(db, testUser, 'get_menu', { restaurant_id: 'R991' }, payload, {
        veg_only: true,
        spice_level: 'spicy',
        max_eta_minutes: 30,
        max_budget: 300,
        explicitCartRemovalIntent: false,
      });
      const menuOut = menuRes.output as { no_exact_match: boolean; dishes: unknown[] };
      assert.equal(menuOut.dishes.length, 0);
      assert.equal(menuOut.no_exact_match, true);
    });

    // 20. extractRequestConstraints avoids minute/budget collision & handles negated removal
    await runTest('20. Prompt constraint parser enforces ETA, budget, spice & avoids collisions', () => {
      const parsed = extractRequestConstraints(
        'Get me spicy veg under 60 minutes and below ₹300, do not remove my cart',
        testUser
      );
      assert.equal(parsed.max_eta_minutes, 60);
      assert.equal(parsed.max_budget, 300);
      assert.equal(parsed.spice_level, 'spicy');
      assert.equal(parsed.explicitCartRemovalIntent, false);

      // Even if LLM omits spice/eta/budget args, executeAgentTool strictly applies extracted constraints
      const payload: GenieAgentPayload = {};
      const res = executeAgentTool(db, testUser, 'search_restaurants', { city: 'Bengaluru', query: 'Split Trap Bistro' }, payload, {
        veg_only: true,
        max_eta_minutes: 30,
        max_budget: 300,
        spice_level: 'spicy',
        explicitCartRemovalIntent: false,
      });
      assert.equal((res.output as { count: number }).count, 0);
    });

    // 21. Exact dish identity match across recommendation -> cart -> order preview
    await runTest('21. Recommended dish matches cart and order preview exactly', () => {
      const u = createEvalUser(db, { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 300 }).user;
      const payload: GenieAgentPayload = {};
      const rc = extractRequestConstraints('Add spicy paneer within 30 minutes under ₹300', u);
      const addRes = executeAgentTool(db, u, 'add_to_cart', { dish_id: 'D9901', quantity: 1 }, payload, rc);
      assert.equal(addRes.status, 'success');
      assert.equal(payload.recommended_dish_id, 'D9901');

      const prevRes = executeAgentTool(db, u, 'preview_order', {}, payload, rc);
      assert.equal(prevRes.status, 'success');
      const liveCart = viewCart(db, u);
      assert.equal(verifyCartAndPreviewDishConsistency('D9901', liveCart, payload.preview).ok, true);
      // Mismatched dish ID must fail consistency check
      assert.equal(verifyCartAndPreviewDishConsistency('D9902', liveCart, payload.preview).ok, false);
    });

    // 22. Existing cart items are NEVER removed without explicit user request
    await runTest('22. Existing cart items protected from implicit removal or replacement', () => {
      const u = createEvalUser(db, { diet: 'veg', allergens: [], city: 'Bengaluru', budget: 600 }).user;
      addToCart(db, u, 'D9901', 1);

      // Direct addToCart from another restaurant throws without removing existing cart item
      assert.throws(
        () => addToCart(db, u, 'D9906', 1),
        (err: unknown) => err instanceof CommerceError && err.code === 'DIFFERENT_RESTAURANT'
      );
      assert.equal(viewCart(db, u).items[0].dish_id, 'D9901');

      const noRemoveRc = extractRequestConstraints('Also add a mild bowl please', u);
      const payload: GenieAgentPayload = {};

      const blockedRemove = executeAgentTool(db, u, 'remove_from_cart', { dish_id: 'D9901' }, payload, noRemoveRc);
      assert.equal(blockedRemove.status, 'blocked');
      assert.equal((blockedRemove.output as { code: string }).code, 'CART_PROTECTION');

      const blockedZero = executeAgentTool(db, u, 'update_cart_quantity', { dish_id: 'D9901', quantity: 0 }, payload, noRemoveRc);
      assert.equal(blockedZero.status, 'blocked');

      const blockedReplace = executeAgentTool(
        db,
        u,
        'add_to_cart',
        { dish_id: 'D9906', quantity: 1, replace_different_restaurant: true },
        payload,
        noRemoveRc
      );
      assert.equal(blockedReplace.status, 'blocked');
      assert.equal(viewCart(db, u).items[0].dish_id, 'D9901');

      // Explicit removal request IS allowed
      const explicitRc = extractRequestConstraints('Please remove D9901 from my cart', u);
      const allowedRemove = executeAgentTool(db, u, 'remove_from_cart', { dish_id: 'D9901' }, payload, explicitRc);
      assert.equal(allowedRemove.status, 'success');
      assert.equal(viewCart(db, u).item_count, 0);
    });

    // 23. Mandatory preview and explicit confirmation still enforced via agent tools
    await runTest('23. Agent place_order requires valid confirmation_id from preview_order', () => {
      const u = createEvalUser(db, { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 300 }).user;
      const payload: GenieAgentPayload = {};
      const rc = extractRequestConstraints('Order exact 30m spicy paneer within 30 minutes under ₹300', u);
      const addRes = executeAgentTool(db, u, 'add_to_cart', { dish_id: 'D9901', quantity: 1 }, payload, rc);
      assert.equal(addRes.status, 'success');

      // Cannot bypass preview
      const directPlace = executeAgentTool(db, u, 'place_order', { confirmation_id: 'invalid-id' }, payload, rc);
      assert.notEqual(directPlace.status, 'success');

      // Must preview first, then place with exact confirmation_id
      const prevRes = executeAgentTool(db, u, 'preview_order', {}, payload, rc);
      assert.equal(prevRes.status, 'success');
      const confId = payload.preview!.confirmation_id;
      const validPlace = executeAgentTool(db, u, 'place_order', { confirmation_id: confId }, payload, rc);
      assert.equal(validPlace.status, 'success');
      assert.equal(payload.order?.status, 'PLACED');
      assert.equal(payload.order?.items[0].dish_id, 'D9901');
    });

    // 24. Original challenge schema mappings: overnight open_hours, numeric price_band, numeric spice_level, prep_minutes
    await runTest('24. Original schema mappings: overnight hours, price_band, spice_level, prep_minutes', () => {
      // Overnight 18:00-02:00 IST checks
      const lateNight = new Date('2026-12-26T18:00:00Z'); // 23:30 IST
      const afterMidnight = new Date('2026-12-26T20:00:00Z'); // 01:30 IST
      const lunchTime = new Date('2026-12-26T08:30:00Z'); // 14:00 IST
      assert.equal(isRestaurantCurrentlyOpen(true, '18:00', '02:00', lateNight).open, true);
      assert.equal(isRestaurantCurrentlyOpen(true, '18:00', '02:00', afterMidnight).open, true);
      assert.equal(isRestaurantCurrentlyOpen(true, '18:00', '02:00', lunchTime).open, false);
      assert.equal(isRestaurantCurrentlyOpen(true, '10:00', '23:00', lunchTime).open, true);
      assert.equal(isRestaurantCurrentlyOpen(false, '10:00', '23:00', lunchTime).open, false);

      // Verify exact preserved numeric->mapped attributes from original dataset
      const r001 = db.prepare('SELECT price_band, avg_price_for_two, open_time, close_time FROM restaurants WHERE id = ?').get('R001') as { price_band: string; avg_price_for_two: number; open_time: string; close_time: string };
      assert.equal(r001.price_band, 'mid'); // original price_band: 2
      assert.equal(r001.avg_price_for_two, 550);
      assert.equal(r001.open_time, '10:00');
      assert.equal(r001.close_time, '23:00');

      const r120 = db.prepare('SELECT price_band, avg_price_for_two, open_time, close_time FROM restaurants WHERE id = ?').get('R120') as { price_band: string; avg_price_for_two: number; open_time: string; close_time: string };
      assert.equal(r120.price_band, 'budget'); // original price_band: 1
      assert.equal(r120.open_time, '18:00');
      assert.equal(r120.close_time, '02:00');

      const d0001 = db.prepare('SELECT spice_level, prep_time_minutes FROM dishes WHERE id = ?').get('D0001') as { spice_level: string; prep_time_minutes: number };
      assert.equal(d0001.spice_level, 'spicy'); // original spice_level: 4
      assert.equal(d0001.prep_time_minutes, 10); // original prep_minutes: 10

      const d0005 = db.prepare('SELECT spice_level, prep_time_minutes FROM dishes WHERE id = ?').get('D0005') as { spice_level: string; prep_time_minutes: number };
      assert.equal(d0005.spice_level, 'medium'); // original spice_level: 2
      assert.equal(d0005.prep_time_minutes, 30); // original prep_minutes: 30

      const d0013 = db.prepare('SELECT spice_level, prep_time_minutes FROM dishes WHERE id = ?').get('D0013') as { spice_level: string; prep_time_minutes: number };
      assert.equal(d0013.spice_level, 'mild'); // original spice_level: 0
      assert.equal(d0013.prep_time_minutes, 12); // original prep_minutes: 12

      // Verify all 40 original intent IDs (1..40) exist cleanly without stale INT-* rows
      const intentIds = (db.prepare('SELECT id FROM intents').all() as Array<{ id: string }>).map((r) => r.id);
      assert.equal(intentIds.length, 40);
      assert.ok(intentIds.includes('1') && intentIds.includes('40'));
      assert.ok(!intentIds.some((id) => id.startsWith('INT-')));
    });

    // Clean up controlled test fixtures
    db.prepare("DELETE FROM restaurants WHERE id IN ('R990', 'R991')").run();
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  const passed = results.filter((r) => r.passed).length;
  console.log(`\nTest Summary: ${passed}/${results.length} passed.`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
