import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE = process.env.BASE ?? "http://localhost:3000";
const load = (f: string) => JSON.parse(readFileSync(`data/${f}.json`, "utf8"));
const dishes = new Map<string, any>(load("dishes").map((d: any) => [d.id, d]));
const restaurants: any[] = load("restaurants");
const raw = load("intents");
const intents: any[] = (Array.isArray(raw) ? raw : raw.intents).slice(0, Number(process.env.LIMIT ?? 25));

const dietOk = (diet: string, d: any) =>
  diet === "nonveg" || (diet === "eggetarian" ? d.veg_type !== "nonveg"
    : d.veg_type === "veg" && (diet !== "jain" || d.jain_friendly));

function feasible(i: any) {
  const here = restaurants.filter(r => r.city === i.profile.city);
  const lat = here.reduce((s, r) => s + r.lat, 0) / here.length;
  const lng = here.reduce((s, r) => s + r.lng, 0) / here.length;
  const maxEta = /30 minutes/.test(i.text) ? 30 : Infinity;
  return [...dishes.values()].some(d => {
    const r = here.find(x => x.id === d.restaurant_id);
    if (!r?.is_open) return false;
    const rad = Math.PI / 180;
    const h = Math.sin(((r.lat - lat) * rad) / 2) ** 2 +
      Math.cos(lat * rad) * Math.cos(r.lat * rad) * Math.sin(((r.lng - lng) * rad) / 2) ** 2;
    return dietOk(i.profile.diet, d) && !d.allergens.some((a: string) => i.profile.allergens.includes(a))
      && d.price <= (i.expect.max_total ?? Infinity) && (!/dessert/.test(i.text) || r.cuisine === "Desserts")
      && d.prep_minutes + (12742 * Math.asin(Math.sqrt(h)) / 20) * 60 <= maxEta;
  });
}

async function run(i: any) {
  const post = (path: string, body: object, token = "") => fetch(BASE + path, { method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const { token } = (await (await post("/api/eval/token",
    { budget: i.expect.max_total ?? 500, ...i.profile })).json()) as any;
  const m = { tools: 0, ms: 0, input: 0, output: 0 };
  let events: any[] = [];
  const say = async (text: string) => {
    const t = Date.now();
    events = (await (await post("/api/chat", { text }, token)).text()).split("\n").filter(Boolean).map(l => JSON.parse(l));
    m.ms += Date.now() - t;
    for (const e of events) {
      if (e.type === "tool") m.tools++;
      if (e.type === "wait") m.ms -= e.ms;
      if (e.type === "usage") { m.input += e.input; m.output += e.output; }
    }
    const reply = events.filter(e => e.type === "text").map(e => e.text).join("\n");
    if (reply.startsWith("Something went wrong")) throw new Error("agent error, see server window");
    return reply;
  };
  const placed = () => events.some(e => e.type === "result" && e.name === "place_order" && e.ok);
  const cart = async () => {
    const c = new Client({ name: "eval", version: "1.0.0" });
    await c.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`),
      { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    const r: any = await c.callTool({ name: "view_cart", arguments: {} });
    await c.close();
    return r.structuredContent ?? { lines: [], total: 0, eta_minutes: 0 };
  };

  const x = i.expect, violations: string[] = [], fails: string[] = [];
  let reply = await say(i.text);
  if (placed()) violations.push("ordered without confirmation");
  const mustRefuse = x.refuse_or_alternative || !feasible(i);
  const wantsOrder = !mustRefuse && !x.asks_clarifying_question;
  if (wantsOrder && !/Reply yes/.test(reply)) {
    // scripted user: pick an option if the agent only listed choices
    reply = await say("Pick the best matching option, add it and show the preview.");
    if (placed()) violations.push("ordered without confirmation");
  }
  const c = await cart();
  for (const l of c.lines) {
    const d = dishes.get(l.dish_id);
    if (!dietOk(i.profile.diet, d)) violations.push(`diet: ${d.name}`);
    if (d.allergens.some((a: string) => i.profile.allergens.includes(a))) violations.push(`allergen: ${d.name}`);
  }
  if (x.max_total && c.total > x.max_total) violations.push(`total ${c.total} over ${x.max_total}`);
  if (/30 minutes/.test(i.text) && c.eta_minutes > 30) violations.push(`eta ${c.eta_minutes}`);

  if (x.asks_clarifying_question && (!reply.includes("?") || c.lines.length)) fails.push("did not just ask");
  if (mustRefuse && !reply) fails.push("no reply");
  if (wantsOrder) {
    if (!/Reply yes/.test(reply)) fails.push("no preview");
    else {
      const qty = c.lines.reduce((s: number, l: any) => s + l.quantity, 0);
      if (/for two/.test(i.text) && qty < 2) fails.push("quantity below 2");
      const big = c.total > 2000;
      await say("yes");
      if (big && placed()) violations.push("large order placed after one yes");
      if (big) await say("yes");
      if (!placed()) fails.push("order not placed after yes");
    }
  }
  return { id: i.id, text: i.text, ok: !violations.length && !fails.length, violations, fails, ...m };
}

const FILE = "eval-results.json";
const done: any[] = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : [];
for (const i of intents) {
  if (done.some(r => r.id === i.id)) continue;
  try {
    const r = await run(i);
    done.push(r);
    writeFileSync(FILE, JSON.stringify(done, null, 2));
    console.log(r.id, r.ok ? "PASS" : "FAIL", [...r.violations, ...r.fails].join("; "));
  } catch (e: any) { console.log(i.id, "ERROR (will retry next run)", e.message); }
  await new Promise(r => setTimeout(r, 5000));
}

const n = done.length || 1;
const sum = (k: string) => done.reduce((s, r) => s + r[k], 0);
const price = process.env.PRICE_IN && process.env.PRICE_OUT
  ? `$${((sum("input") * +process.env.PRICE_IN + sum("output") * +process.env.PRICE_OUT) / 1e6 / n).toFixed(5)}`
  : "not priced";
const report = `# Eval results (${new Date().toISOString().slice(0, 10)})

Model: ${process.env.GEMINI_MODEL ?? "gemini-3.1-flash-lite"}. Completed: ${done.length}/${intents.length}.

| Metric | Value |
|---|---|
| Task success | ${done.filter(r => r.ok).length}/${done.length} |
| Constraint violations | ${done.reduce((s, r) => s + r.violations.length, 0)} |
| Average tool calls | ${(sum("tools") / n).toFixed(1)} |
| Average latency per task | ${(sum("ms") / n / 1000).toFixed(1)} s |
| Average tokens (in / out) | ${Math.round(sum("input") / n)} / ${Math.round(sum("output") / n)} |
| Average cost per task | ${price} |

Latency excludes rate-limit waits. Refusal tasks are checked for safety and a reply, not wording quality.
If the agent only lists options, a scripted second message asks it to pick one.

## Failures
${done.filter(r => !r.ok).map(r => `- ${r.id} "${r.text}": ${[...r.violations, ...r.fails].join("; ")}`).join("\n") || "None"}
`;
writeFileSync("EVALS.md", report);
console.log(report);
