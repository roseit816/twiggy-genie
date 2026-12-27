import express from "express";
import { randomUUID } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createUser, issueToken, login, saveProfile, userFor } from "./auth.ts";
import { buildServer } from "./mcp.ts";
import { chat } from "./genie.ts";

const app = express();
app.use(express.json());
app.use(express.static("public"));
const PORT = Number(process.env.PORT ?? 3000);

app.post("/api/chat", async (req, res) => {
  const token = (req.headers.authorization ?? "").replace(/^Bearer /i, "");
  if (!userFor(token)) return void res.sendStatus(401);
  res.setHeader("content-type", "application/x-ndjson");
  const emit = (e: object) => void res.write(JSON.stringify(e) + "\n");
  try { await chat(token, String(req.body.text ?? "").slice(0, 1000), PORT, emit); }
  catch (e) { console.error(e); emit({ type: "text", text: "Something went wrong. Check the server window." }); }
  res.end();
});

app.post("/api/eval/token", (req, res) => {
  const id = createUser(`eval-${randomUUID()}@test.local`, randomUUID(), req.body);
  res.json({ token: issueToken(id) });
});
app.post("/api/signup", (req, res) => {
  const { email, password, profile } = req.body;
  if (!email || !password || password.length < 8) return void res.status(400).json({ error: "Email and 8+ char password required" });
  res.json({ token: issueToken(createUser(email, password, profile)) });
});
app.post("/api/login", (req, res) => {
  const token = login(String(req.body.email), String(req.body.password));
  token ? res.json({ token }) : res.status(401).json({ error: "Wrong email or password" });
});
app.put("/api/profile", (req, res) => {
  const u = userFor(req.headers.authorization);
  if (!u) return void res.sendStatus(401);
  saveProfile(u.id, req.body);
  res.sendStatus(204);
});

app.post("/mcp", async (req, res, next) => {
  try {
    const u = userFor(req.headers.authorization);
    if (!u) return void res.status(401).json({ error: "Invalid token" });
    const server = buildServer(u);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => { transport.close(); server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) { next(e); }
});
app.all("/mcp", (_req, res) => void res.sendStatus(405));
app.use((e: any, _req: any, res: any, _next: any) => { console.error(e); res.status(400).json({ error: "Bad request" }); });
app.listen(PORT, () => console.log("Twiggy on :3000, MCP at /mcp"));
