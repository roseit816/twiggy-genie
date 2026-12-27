import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { db } from "./db.ts";
import type { User } from "./service.ts";

export const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
export const Profile = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.enum(ALLERGENS)),
  city: z.string(),
  budget: z.number().int().positive(),
  address: z.string().default("Default address"),
});
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export function saveProfile(id: number, input: unknown) {
  const p = Profile.parse(input);
  const c = db.prepare("SELECT AVG(lat) lat, AVG(lng) lng FROM restaurants WHERE city=?").get(p.city) as any;
  if (c.lat === null) throw new Error("Unsupported city");
  db.prepare("UPDATE users SET city=?,address=?,lat=?,lng=?,diet=?,allergens=?,budget=? WHERE id=?")
    .run(p.city, p.address, c.lat, c.lng, p.diet, JSON.stringify(p.allergens), p.budget, id);
}
export function createUser(email: string, password: string, profile: unknown) {
  Profile.parse(profile);
  const salt = randomBytes(16).toString("hex");
  const pass = `${salt}:${scryptSync(password, salt, 32).toString("hex")}`;
  const id = Number(db.prepare("INSERT INTO users(email,pass) VALUES(?,?)").run(email, pass).lastInsertRowid);
  try { saveProfile(id, profile); }
  catch (e) { db.prepare("DELETE FROM users WHERE id=?").run(id); throw e; }
  return id;
}
export function issueToken(userId: number) {
  const token = randomBytes(32).toString("hex");
  db.prepare("INSERT INTO tokens VALUES(?,?)").run(sha(token), userId);
  return token;
}
export function login(email: string, password: string) {
  const u = db.prepare("SELECT id,pass FROM users WHERE email=?").get(email) as any;
  if (!u) return null;
  const [salt, hash] = u.pass.split(":");
  return timingSafeEqual(scryptSync(password, salt, 32), Buffer.from(hash, "hex")) ? issueToken(u.id) : null;
}
export const userFor = (header = "") =>
  db.prepare("SELECT u.* FROM users u JOIN tokens t ON t.user_id=u.id WHERE t.hash=?")
    .get(sha(header.replace(/^Bearer /i, ""))) as User | undefined;
