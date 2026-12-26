import type Database from 'better-sqlite3';

export function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      address TEXT NOT NULL,
      city TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      diet TEXT NOT NULL CHECK(diet IN ('veg', 'nonveg', 'jain', 'eggetarian')),
      allergens_json TEXT NOT NULL DEFAULT '[]',
      budget REAL NOT NULL DEFAULT 500,
      is_eval INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      cuisine TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      rating REAL NOT NULL,
      open_time TEXT NOT NULL,
      close_time TEXT NOT NULL,
      is_open INTEGER NOT NULL,
      price_band TEXT NOT NULL,
      avg_price_for_two REAL NOT NULL,
      delivery_base_minutes INTEGER NOT NULL DEFAULT 12
    );

    CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);
    CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants(cuisine);

    CREATE TABLE IF NOT EXISTS dishes (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Mains',
      description TEXT NOT NULL DEFAULT '',
      veg_type TEXT NOT NULL CHECK(veg_type IN ('veg', 'nonveg', 'egg')),
      jain_friendly INTEGER NOT NULL DEFAULT 0,
      spice_level TEXT NOT NULL CHECK(spice_level IN ('mild', 'medium', 'spicy', 'extra_spicy')),
      allergens_json TEXT,
      allergens_verified INTEGER NOT NULL DEFAULT 1,
      price REAL NOT NULL,
      prep_time_minutes INTEGER NOT NULL,
      rating REAL NOT NULL,
      is_available INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);
    CREATE INDEX IF NOT EXISTS idx_dishes_veg ON dishes(veg_type);

    CREATE TABLE IF NOT EXISTS intents (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      prompt TEXT NOT NULL,
      user_profile_json TEXT NOT NULL,
      expected_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      dish_id TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, dish_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
      FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_cart_user ON cart_items(user_id);

    CREATE TABLE IF NOT EXISTS order_confirmations (
      confirmation_id_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      cart_hash TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      total REAL NOT NULL,
      requires_high_value_approval INTEGER NOT NULL DEFAULT 0,
      high_value_approved INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_confirmations_user ON order_confirmations(user_id);

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      restaurant_name TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
      items_json TEXT NOT NULL,
      subtotal REAL NOT NULL,
      delivery_fee REAL NOT NULL,
      tax REAL NOT NULL,
      total REAL NOT NULL,
      delivery_address TEXT NOT NULL,
      city TEXT NOT NULL,
      estimated_delivery_minutes INTEGER NOT NULL,
      estimated_delivery_at TEXT NOT NULL,
      status_history_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      next_status_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      tool_traces_json TEXT NOT NULL DEFAULT '[]',
      payload_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages(user_id);

    CREATE TABLE IF NOT EXISTS preference_memory (
      user_id TEXT PRIMARY KEY,
      favorite_cuisines_json TEXT NOT NULL DEFAULT '[]',
      favorite_dishes_json TEXT NOT NULL DEFAULT '[]',
      last_restaurant_id TEXT,
      last_order_total REAL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
}
