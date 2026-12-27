import { randomUUID } from "node:crypto";
import { db } from "./db.ts";

export const HIGH_VALUE = 2000;
export type User = { id: number; city: string; address: string; lat: number; lng: number;
  diet: "veg" | "jain" | "eggetarian" | "nonveg"; allergens: string; budget: number };
export class Refusal extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
const refuse = (c: string, m: string): never => { throw new Refusal(c, m); };
const all = (sql: string, ...a: any[]) => db.prepare(sql).all(...a) as any[];
const one = (sql: string, ...a: any[]) => db.prepare(sql).get(...a) as any;

const dietOk = {
  veg: (d: any) => d.veg_type === "veg",
  jain: (d: any) => d.veg_type === "veg" && d.jain === 1,
  eggetarian: (d: any) => d.veg_type !== "nonveg",
  nonveg: (_: any) => true,
};
function blocked(u: User, d: any, extra: string[] = []) {
  const bad = [...JSON.parse(u.allergens), ...extra];
  if (!dietOk[u.diet](d)) return "DIET_BLOCKED";
  if (JSON.parse(d.allergens).some((a: string) => bad.includes(a))) return "ALLERGEN_BLOCKED";
  return null;
}
function eta(u: User, r: any, prep: number) {
  const rad = Math.PI / 180;
  const h = Math.sin(((r.lat - u.lat) * rad) / 2) ** 2 +
    Math.cos(u.lat * rad) * Math.cos(r.lat * rad) * Math.sin(((r.lng - u.lng) * rad) / 2) ** 2;
  return Math.ceil(prep + (12742 * Math.asin(Math.sqrt(h)) / 20) * 60); // 20 km/h
}
const view = (u: User, r: any, d: any) => ({ dish_id: d.id, name: d.name, restaurant_id: r.id, price: d.price,
  veg_type: d.veg_type, spice_level: d.spice, allergens: JSON.parse(d.allergens) as string[],
  rating: d.rating, eta_minutes: eta(u, r, d.prep) });

export type Filters = { query?: string; cuisine?: string; veg_only?: boolean; max_price?: number; min_rating?: number;
  max_eta?: number; min_spice?: number; max_spice?: number; exclude_allergens?: string[] };

export function search(u: User, f: Filters) {
  const out: any[] = [];
  for (const r of all("SELECT * FROM restaurants WHERE city=? AND is_open=1", u.city)) {
    if (f.cuisine && !r.cuisine.toLowerCase().startsWith(f.cuisine.toLowerCase().replace(/s$/, ""))) continue;
    if (r.rating < (f.min_rating ?? 0)) continue;
    const dishes = all("SELECT * FROM dishes WHERE restaurant_id=?", r.id)
      .filter(d => !blocked(u, d, f.exclude_allergens) && (!f.veg_only || d.veg_type === "veg")
        && d.price <= (f.max_price ?? Infinity) && d.spice >= (f.min_spice ?? 0) && d.spice <= (f.max_spice ?? 5)
        && (!f.query || f.query.toLowerCase().split(" ").every(w => d.name.toLowerCase().includes(w))))
      .map(d => view(u, r, d))
      .filter(d => d.eta_minutes <= (f.max_eta ?? Infinity))
      .sort((a, b) => b.rating - a.rating);
    if (dishes.length) out.push({ restaurant_id: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating,
      dishes: dishes.slice(0, 3) });
  }
  return { restaurants: out.sort((a, b) => b.rating - a.rating).slice(0, 8) };
}

function openRestaurant(u: User, id: string) {
  const r = one("SELECT * FROM restaurants WHERE id=?", id);
  if (!r || r.city !== u.city) refuse("NOT_FOUND", "No such restaurant in your city");
  if (!r.is_open) refuse("RESTAURANT_CLOSED", "This restaurant is closed");
  return r;
}
export function menu(u: User, restaurant_id: string) {
  const r = openRestaurant(u, restaurant_id);
  return { restaurant_id, name: r.name, dishes: all("SELECT * FROM dishes WHERE restaurant_id=?", r.id)
    .filter(d => !blocked(u, d)).map(d => view(u, r, d)) };
}

const loadCart = (u: User) => {
  const c = one("SELECT * FROM carts WHERE user_id=?", u.id);
  return { items: c ? JSON.parse(c.items) as { dish_id: string; quantity: number }[] : [], version: c?.version ?? 0 };
};
// Every line is re-checked on each read, so a profile change cannot leave an unsafe item behind.
function priced(u: User) {
  const { items, version } = loadCart(u);
  let minutes = 0;
  const lines = items.map(i => {
    const d = one("SELECT * FROM dishes WHERE id=?", i.dish_id);
    const r = openRestaurant(u, d.restaurant_id);
    const b = blocked(u, d);
    if (b) refuse(b, `${d.name} is not allowed by your profile; remove it`);
    minutes = Math.max(minutes, eta(u, r, d.prep));
    return { dish_id: d.id, name: d.name, quantity: i.quantity, line_total: d.price * i.quantity };
  });
  const total = lines.reduce((s, l) => s + l.line_total, 0);
  return { lines, total, eta_minutes: minutes, over_budget: total > u.budget, version };
}

export function viewCart(u: User) { const { version, ...c } = priced(u); return c; }

/** Sets the quantity of a dish; 0 removes it. */
export function setItem(u: User, dish_id: string, quantity: number) {
  const { items, version } = loadCart(u);
  const rest = items.filter(i => i.dish_id !== dish_id);
  if (quantity > 0) {
    const d = one("SELECT * FROM dishes WHERE id=?", dish_id) ?? refuse("NOT_FOUND", "No such dish");
    openRestaurant(u, d.restaurant_id);
    const b = blocked(u, d);
    if (b) refuse(b, `${d.name} is not allowed by your profile`);
    if (rest.some(i => one("SELECT restaurant_id r FROM dishes WHERE id=?", i.dish_id).r !== d.restaurant_id))
      refuse("MIXED_CART", "Cart holds another restaurant's items; set them to quantity 0 first");
    rest.push({ dish_id, quantity });
  }
  db.prepare("INSERT OR REPLACE INTO carts VALUES(?,?,?)").run(u.id, JSON.stringify(rest), version + 1);
  return viewCart(u);
}

export function preview(u: User) {
  const { version, ...c } = priced(u);
  if (!c.lines.length) refuse("EMPTY_CART", "Cart is empty");
  const confirmation_id = randomUUID();
  const expires = Date.now() + 5 * 60_000;
  db.prepare("INSERT INTO confirmations(id,user_id,version,total,expires_at) VALUES(?,?,?,?,?)")
    .run(confirmation_id, u.id, version, c.total, expires);
  return { ...c, address: u.address, confirmation_id, expires_at: new Date(expires).toISOString(),
    needs_high_value_ack: c.total > HIGH_VALUE };
}

export function place(u: User, confirmation_id: string, ack = false) {
  const c = priced(u);
  const conf = one("SELECT * FROM confirmations WHERE id=? AND user_id=?", confirmation_id, u.id);
  if (!conf || conf.used || conf.expires_at < Date.now() || conf.version !== c.version || conf.total !== c.total)
    refuse("BAD_CONFIRMATION", "Confirmation is invalid, expired, used or the cart changed; preview again");
  if (c.total > HIGH_VALUE && !ack)
    refuse("HIGH_VALUE", `Total is ₹${c.total}. Ask the user again, then set acknowledge_high_value`);
  if (!db.prepare("UPDATE confirmations SET used=1 WHERE id=? AND used=0").run(confirmation_id).changes)
    refuse("BAD_CONFIRMATION", "Already used");
  const order_id = randomUUID();
  db.prepare("INSERT INTO orders(id,user_id,items,total,address,placed_at) VALUES(?,?,?,?,?,?)")
    .run(order_id, u.id, JSON.stringify(c.lines), c.total, u.address, Date.now());
  db.prepare("UPDATE carts SET items='[]', version=version+1 WHERE user_id=?").run(u.id);
  return track(u, order_id);
}

const STEPS = [[420, "DELIVERED"], [240, "OUT_FOR_DELIVERY"], [90, "PREPARING"], [30, "ACCEPTED"], [0, "PLACED"]] as const;
export function track(u: User, order_id: string) {
  const o = one("SELECT * FROM orders WHERE id=? AND user_id=?", order_id, u.id) ?? refuse("NOT_FOUND", "No such order");
  const age = (Date.now() - o.placed_at) / 1000;
  return { order_id, total: o.total as number,
    status: o.cancelled ? "CANCELLED" : STEPS.find(([s]) => age >= s)![1] };
}
export function cancel(u: User, order_id: string) {
  if (!["PLACED", "ACCEPTED"].includes(track(u, order_id).status))
    refuse("TOO_LATE", "Order can no longer be cancelled");
  db.prepare("UPDATE orders SET cancelled=1 WHERE id=?").run(order_id);
  return track(u, order_id);
}
