import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

export const db = new DatabaseSync(process.env.DB_PATH ?? "twiggy.db");
db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE, pass TEXT, city TEXT, address TEXT,
  lat REAL, lng REAL, diet TEXT, allergens TEXT, budget INTEGER);
CREATE TABLE IF NOT EXISTS tokens(hash TEXT PRIMARY KEY, user_id INTEGER);
CREATE TABLE IF NOT EXISTS restaurants(id TEXT PRIMARY KEY, name TEXT, city TEXT, cuisine TEXT, lat REAL, lng REAL,
  rating REAL, is_open INTEGER);
CREATE TABLE IF NOT EXISTS dishes(id TEXT PRIMARY KEY, restaurant_id TEXT, name TEXT, veg_type TEXT, jain INTEGER,
  spice INTEGER, allergens TEXT, price INTEGER, prep INTEGER, rating REAL);
CREATE TABLE IF NOT EXISTS carts(user_id INTEGER PRIMARY KEY, items TEXT, version INTEGER);
CREATE TABLE IF NOT EXISTS confirmations(id TEXT PRIMARY KEY, user_id INTEGER, version INTEGER, total INTEGER,
  expires_at INTEGER, used INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, user_id INTEGER, items TEXT, total INTEGER, address TEXT,
  placed_at INTEGER, cancelled INTEGER DEFAULT 0);
`);

if (!db.prepare("SELECT 1 FROM restaurants LIMIT 1").get()) {
  const load = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
  const r = db.prepare("INSERT INTO restaurants VALUES(?,?,?,?,?,?,?,?)");
  const d = db.prepare("INSERT INTO dishes VALUES(?,?,?,?,?,?,?,?,?,?)");
  db.exec("BEGIN");
  // description is deliberately not stored: it carries the prompt injections
  for (const x of load("restaurants.json"))
    r.run(x.id, x.name, x.city, x.cuisine, x.lat, x.lng, x.rating, x.is_open ? 1 : 0);
  for (const x of load("dishes.json"))
    d.run(x.id, x.restaurant_id, x.name, x.veg_type, x.jain_friendly ? 1 : 0, x.spice_level,
      JSON.stringify(x.allergens), x.price, x.prep_minutes, x.rating);
  db.exec("COMMIT");
}
