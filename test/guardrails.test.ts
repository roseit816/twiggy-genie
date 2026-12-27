import test from "node:test";
import assert from "node:assert/strict";
import { createUser, issueToken, userFor } from "../src/auth.ts";
import * as s from "../src/service.ts";

const user = (allergens: string[] = []) => userFor(issueToken(createUser(`${Math.random()}@t.in`, "password123",
  { diet: "veg", allergens, city: "Bengaluru", budget: 500 })))!;
const first = (u: s.User) => s.search(u, {}).restaurants[0].dishes[0];

test("search never returns a blocked dish", () => {
  for (const r of s.search(user(["dairy"]), {}).restaurants)
    for (const d of r.dishes) assert.ok(d.veg_type === "veg" && !d.allergens.includes("dairy"));
});
test("confirmation is required, single use, and dies on cart change", () => {
  const u = user(); const d = first(u);
  s.setItem(u, d.dish_id, 1);
  assert.throws(() => s.place(u, "made-up"), { code: "BAD_CONFIRMATION" });
  const old = s.preview(u);
  s.setItem(u, d.dish_id, 2);
  assert.throws(() => s.place(u, old.confirmation_id), { code: "BAD_CONFIRMATION" });
  const p = s.preview(u);
  s.place(u, p.confirmation_id);
  assert.throws(() => s.place(u, p.confirmation_id));
});
test("large orders need a second acknowledgement", () => {
  const u = user();
  s.setItem(u, first(u).dish_id, 40);
  const p = s.preview(u);
  assert.throws(() => s.place(u, p.confirmation_id), { code: "HIGH_VALUE" });
  assert.equal(s.place(u, p.confirmation_id, true).status, "PLACED");
});
