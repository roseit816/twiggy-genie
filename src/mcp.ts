import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as s from "./service.ts";
import { ALLERGENS } from "./auth.ts";

const dish = z.object({ dish_id: z.string(), name: z.string(), restaurant_id: z.string(), price: z.number(),
  veg_type: z.string(), spice_level: z.number(), allergens: z.array(z.string()), rating: z.number(),
  eta_minutes: z.number() });
const cart = {
  lines: z.array(z.object({ dish_id: z.string(), name: z.string(), quantity: z.number(), line_total: z.number() })),
  total: z.number(), eta_minutes: z.number(), over_budget: z.boolean() };
const order = { order_id: z.string(), total: z.number(), status: z.string() };
const id = { order_id: z.string() };

export function buildServer(u: s.User) {
  const server = new McpServer({ name: "twiggy", version: "1.0.0" });
  const tool = (name: string, description: string, inputSchema: any, outputSchema: any, run: (a: any) => object) =>
    server.registerTool(name, { description, inputSchema, outputSchema }, async (args: any) => {
      try {
        const out = run(args) as any;
        return { content: [{ type: "text" as const, text: JSON.stringify(out) }], structuredContent: out };
      } catch (e) {
        if (!(e instanceof s.Refusal)) throw e;
        return { isError: true, content: [{ type: "text" as const, text: `${e.code}: ${e.message}` }] };
      }
    });

  tool("search_restaurants", "Search open restaurants and dishes that fit the user's diet and allergies", {
    query: z.string().optional(), cuisine: z.string().optional(), veg_only: z.boolean().optional(),
    max_price: z.number().optional(), min_rating: z.number().optional(), max_eta: z.number().optional(),
    min_spice: z.number().optional(), max_spice: z.number().optional(),
    exclude_allergens: z.array(z.enum(ALLERGENS)).optional(),
  }, { restaurants: z.array(z.object({ restaurant_id: z.string(), name: z.string(), cuisine: z.string(),
    rating: z.number(), dishes: z.array(dish) })) }, a => s.search(u, a));
  tool("get_menu", "Menu of one restaurant, filtered to what the user can eat", { restaurant_id: z.string() },
    { restaurant_id: z.string(), name: z.string(), dishes: z.array(dish) }, a => s.menu(u, a.restaurant_id));
  tool("add_to_cart", "Set a dish's quantity in the cart (not additive; 0 removes)",
    { dish_id: z.string(), quantity: z.number().int().min(0).max(50) }, cart,
    a => s.setItem(u, a.dish_id, a.quantity));
  tool("view_cart", "Show the cart", {}, cart, () => s.viewCart(u));
  tool("preview_order", "Preview the order. Show it to the user and wait for a yes before placing", {},
    { ...cart, address: z.string(), confirmation_id: z.string(), expires_at: z.string(),
      needs_high_value_ack: z.boolean() }, () => s.preview(u));
  tool("place_order", "Place a previewed order, only after the user says yes",
    { confirmation_id: z.string(), acknowledge_high_value: z.boolean().optional() }, order,
    a => s.place(u, a.confirmation_id, a.acknowledge_high_value));
  tool("track_order", "Order status", id, order, a => s.track(u, a.order_id));
  tool("cancel_order", "Cancel before preparation starts", id, order, a => s.cancel(u, a.order_id));
  return server;
}
