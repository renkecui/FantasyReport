import assert from "node:assert/strict";
import { test } from "node:test";
import { SessionToken } from "../src/session-token.js";
import { SessionVersions } from "../src/session-versions.js";
import { Sessions } from "../src/sessions.js";
import { TeamCredentials } from "../src/team-credentials.js";
import { FakeKv } from "./fake-kv.js";
import { FakeTeams } from "./fake-teams.js";

const NOW = Date.parse("2026-11-09T12:00:00Z") / 1000;
const DAY = 24 * 60 * 60;

function sessions(kv = new FakeKv(), sessionEnd = "2027-07-01") {
  return new Sessions({
    tokens: new SessionToken("secret", "hoops"), teams: new FakeTeams(["A", "B"]),
    credentials: new TeamCredentials(kv), versions: new SessionVersions(kv), sessionEnd,
  });
}

test("remember me lasts 30 days, otherwise 12 hours", async () => {
  const s = sessions();
  assert.equal((await s.issue("A", true, null, NOW)).exp, NOW + 30 * DAY);
  assert.equal((await s.issue("A", false, null, NOW)).exp, NOW + 12 * 60 * 60);
});

test("no session lasts past SESSION_END; a past SESSION_END is ignored", async () => {
  const end = Date.parse("2026-11-20") / 1000;
  assert.equal((await sessions(new FakeKv(), "2026-11-20").issue("A", true, null, NOW)).exp, end);
  assert.equal((await sessions(new FakeKv(), "2026-01-01").issue("A", true, null, NOW)).exp, NOW + 30 * DAY);
});

test("a token verifies until it expires", async () => {
  const s = sessions();
  const { token } = await s.issue("A", false, null, NOW);
  assert.equal((await s.verify(token, NOW + 60)).team, "A");
  assert.equal(await s.verify(token, NOW + 13 * 60 * 60), null);
});

test("raising a team's session version logs out only that team", async () => {
  const kv = new FakeKv();
  const s = sessions(kv);
  const a = (await s.issue("A", true, null, NOW)).token;
  const b = (await s.issue("B", true, null, NOW)).token;
  await kv.put("session-version:A", "1");
  assert.equal(await s.verify(a, NOW + 60), null);
  assert.equal((await s.verify(b, NOW + 60)).team, "B");
  const again = (await s.issue("A", true, null, NOW + 120)).token;
  assert.equal((await s.verify(again, NOW + 180)).v, 1);
});

test("setting or changing a team's password logs out only that team", async () => {
  const kv = new FakeKv();
  const s = sessions(kv);
  const a = (await s.issue("A", true, null, NOW)).token;
  const b = (await s.issue("B", true, null, NOW)).token;
  await kv.put("team-password:A", "pbkdf2$1000$c2FsdHNhbHQ$one");
  assert.equal(await s.verify(a, NOW + 60), null);
  assert.equal((await s.verify(b, NOW + 60)).team, "B");
  const withPw = (await s.issue("A", true, "pbkdf2$1000$c2FsdHNhbHQ$one", NOW)).token;
  assert.equal((await s.verify(withPw, NOW + 60)).team, "A");
  await kv.put("team-password:A", "pbkdf2$1000$c2FsdHNhbHQ$two");
  assert.equal(await s.verify(withPw, NOW + 60), null);
});

test("teams no longer in the league and old-style tokens are refused", async () => {
  const s = sessions();
  const tokens = new SessionToken("secret", "hoops");
  const gone = await tokens.sign({ team: "Z", iat: NOW, exp: NOW + DAY, r: true, v: 0, c: "league" });
  const old = await tokens.sign({ team: "A", exp: NOW + DAY });
  assert.equal(await s.verify(gone, NOW), null);
  assert.equal(await s.verify(old, NOW), null);
});

test("remember-me tokens are renewed once past half their life", async () => {
  const s = sessions();
  const issued = await s.issue("A", true, null, NOW);
  const payload = await s.verify(issued.token, NOW);
  assert.equal(await s.renew(payload, NOW + 14 * DAY), null);
  const fresh = await s.renew(payload, NOW + 16 * DAY);
  assert.equal(fresh.exp, NOW + 46 * DAY);
  const p2 = await s.verify(fresh.token, NOW + 16 * DAY);
  assert.equal(p2.team, "A");
  assert.equal(p2.iat, NOW + 16 * DAY);
});

test("short sessions and sessions capped by SESSION_END aren't renewed", async () => {
  const s = sessions();
  const short = await s.verify((await s.issue("A", false, null, NOW)).token, NOW);
  assert.equal(await s.renew(short, NOW + 11 * 60 * 60), null);
  const capped = sessions(new FakeKv(), "2026-11-20");
  const p = await capped.verify((await capped.issue("A", true, null, NOW)).token, NOW);
  assert.equal(await capped.renew(p, NOW + 8 * DAY), null);
});
