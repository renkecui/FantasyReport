import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiWorker } from "../src/api-worker.js";
import { FakeKv } from "./fake-kv.js";
import { FakeRateLimit } from "./fake-rate-limit.js";
import { FakeTeams } from "./fake-teams.js";

const ORIGIN = "https://renkecui.github.io";

function worker(env = {}) {
  return new ApiWorker({
    LEAGUE_PASSWORD: "hoops", TOKEN_SECRET: "s3cret", ALLOWED_ORIGINS: ORIGIN,
    SESSION_END: "2099-01-01", LEAGUE_JSON_URL: "https://example.com/league.json", KV: new FakeKv(),
    LOGIN_IP_LIMIT: new FakeRateLimit(50), LOGIN_FAILURE_LIMIT: new FakeRateLimit(50), ...env,
  }, { teams: new FakeTeams(["A", "B"]) });
}

async function call(w, method, path, { body, token, origin = ORIGIN, headers: extra = {}, raw } = {}) {
  const headers = { Origin: origin };
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  Object.assign(headers, extra);
  const res = await w.handle(new Request(`https://api.example.com${path}`,
    { method, headers, body: raw ?? (body ? JSON.stringify(body) : undefined) }));
  return { status: res.status, headers: res.headers, json: res.status === 204 ? null : await res.json() };
}

test("themes are public and include CORS headers for the site", async () => {
  const res = await call(worker(), "GET", "/themes");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.ok(res.json.themes.length >= 10);
  assert.notEqual(res.json.assignments.A, res.json.assignments.B);
});

test("other origins get no CORS headers; preflight works", async () => {
  const w = worker();
  assert.equal((await call(w, "GET", "/themes", { origin: "https://evil.example" })).headers.get("Access-Control-Allow-Origin"), null);
  const pre = await call(w, "OPTIONS", "/login");
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get("Access-Control-Allow-Methods"), /PUT/);
});

test("every response says nosniff", async () => {
  const w = worker();
  for (const res of [await call(w, "GET", "/themes"), await call(w, "OPTIONS", "/login"),
    await call(w, "GET", "/nowhere"), await call(w, "GET", "/me")]) {
    assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
  }
});

test("log in, see who I am, pick a theme", async () => {
  const w = worker();
  const login = await call(w, "POST", "/login", { body: { team: "A", password: "hoops", remember: true } });
  assert.equal(login.status, 200);
  const me = await call(w, "GET", "/me", { token: login.json.token });
  assert.equal(me.json.team, "A");
  assert.equal(me.json.token, undefined);  // fresh token: nothing to renew yet
  const before = (await call(w, "GET", "/themes")).json.assignments;
  const free = (await call(w, "GET", "/themes")).json.themes.map(t => t.id).find(id => !Object.values(before).includes(id));
  const picked = await call(w, "PUT", "/me/theme", { token: login.json.token, body: { theme: free } });
  assert.equal(picked.status, 200);
  assert.equal(picked.json.assignments.A, free);
  const taken = await call(w, "PUT", "/me/theme", { token: login.json.token, body: { theme: before.B } });
  assert.equal(taken.status, 409);
  assert.equal(taken.json.takenBy, "B");
});

test("GET /me hands out a fresh token for an old remember-me session", async () => {
  const w = worker();
  const now = Math.floor(Date.now() / 1000);
  const old = await w.sessions.issue("A", true, null, now - 20 * 24 * 60 * 60);
  const me = await call(w, "GET", "/me", { token: old.token });
  assert.equal(me.status, 200);
  assert.ok(me.json.token && me.json.exp > old.exp);
  assert.equal((await call(w, "GET", "/me", { token: me.json.token })).json.team, "A");
});

test("bumping a team's session version logs it out", async () => {
  const kv = new FakeKv();
  const w = worker({ KV: kv });
  const { token } = (await call(w, "POST", "/login", { body: { team: "A", password: "hoops" } })).json;
  await kv.put("session-version:A", "1");
  assert.equal((await call(w, "GET", "/me", { token })).status, 401);
});

test("no token or a bad token can't change themes", async () => {
  const w = worker();
  assert.equal((await call(w, "PUT", "/me/theme", { body: { theme: "royal" } })).status, 401);
  assert.equal((await call(w, "PUT", "/me/theme", { token: "a.b", body: { theme: "royal" } })).status, 401);
  assert.equal((await call(w, "POST", "/login", { body: { team: "A", password: "nope" } })).status, 401);
  assert.equal((await call(w, "GET", "/nowhere")).status, 404);
});

test("logins are rate limited per IP address", async () => {
  const w = worker({ LOGIN_IP_LIMIT: new FakeRateLimit(2) });
  const ip = { "CF-Connecting-IP": "203.0.113.9" };
  for (let i = 0; i < 2; i++) {
    assert.equal((await call(w, "POST", "/login", { body: { team: "A", password: "x" }, headers: ip })).status, 401);
  }
  assert.equal((await call(w, "POST", "/login", { body: { team: "A", password: "hoops" }, headers: ip })).status, 429);
  const other = { "CF-Connecting-IP": "203.0.113.10" };
  assert.equal((await call(w, "POST", "/login", { body: { team: "A", password: "hoops" }, headers: other })).status, 200);
});

test("bodies must be JSON and small", async () => {
  const w = worker();
  const text = await call(w, "POST", "/login", { raw: '{"team":"A","password":"hoops"}', headers: { "Content-Type": "text/plain" } });
  assert.equal(text.status, 415);
  const none = await call(w, "POST", "/login", { raw: '{"team":"A","password":"hoops"}' });
  assert.equal(none.status, 415);
  const charset = await call(w, "POST", "/login", { raw: '{"team":"A","password":"hoops"}',
    headers: { "Content-Type": "application/json; charset=utf-8" } });
  assert.equal(charset.status, 200);
  const big = JSON.stringify({ team: "A", password: "x".repeat(5000) });
  assert.equal((await call(w, "POST", "/login", { raw: big, headers: { "Content-Type": "application/json" } })).status, 413);
  assert.equal((await call(w, "POST", "/login", { raw: "[1]", headers: { "Content-Type": "application/json" } })).status, 400);
});
