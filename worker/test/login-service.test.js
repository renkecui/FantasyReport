import assert from "node:assert/strict";
import { test } from "node:test";
import { HttpError } from "../src/http-error.js";
import { LoginGuard } from "../src/login-guard.js";
import { LoginService } from "../src/login-service.js";
import { PasswordHash } from "../src/password-hash.js";
import { SessionToken } from "../src/session-token.js";
import { SessionVersions } from "../src/session-versions.js";
import { Sessions } from "../src/sessions.js";
import { TeamCredentials } from "../src/team-credentials.js";
import { FakeKv } from "./fake-kv.js";
import { FakeRateLimit } from "./fake-rate-limit.js";
import { FakeTeams } from "./fake-teams.js";

const NOW = Date.parse("2026-11-09T12:00:00Z") / 1000;

function service({ kv = new FakeKv(), ipLimit = new FakeRateLimit(99), failureLimit = new FakeRateLimit(99) } = {}) {
  const teams = new FakeTeams(["A", "B"]);
  const credentials = new TeamCredentials(kv);
  const sessions = new Sessions({
    tokens: new SessionToken("secret", "hoops"), teams, credentials,
    versions: new SessionVersions(kv), sessionEnd: "2027-07-01",
  });
  const guard = new LoginGuard({ ipLimit, failureLimit, kv });
  return { kv, sessions, login: new LoginService({ password: "hoops", credentials, sessions, teams, guard }) };
}

test("a team without its own password logs in with the league password", async () => {
  const { login, sessions } = service();
  const res = await login.login({ team: "A", password: "hoops" }, "1.2.3.4", NOW);
  assert.equal(res.team, "A");
  assert.equal(res.exp, NOW + Sessions.SHORT_SECONDS);
  assert.equal((await sessions.verify(res.token, NOW)).team, "A");
});

test("a team with its own password must use it; the league password no longer works for it", async () => {
  const { login, kv } = service();
  await kv.put("team-password:A", await PasswordHash.create("own-pass", 1000));
  assert.equal((await login.login({ team: "A", password: "own-pass" }, "ip", NOW)).team, "A");
  await assert.rejects(login.login({ team: "A", password: "hoops" }, "ip", NOW), e => e.status === 401);
  await assert.rejects(login.login({ team: "B", password: "own-pass" }, "ip", NOW), e => e.status === 401);
  assert.equal((await login.login({ team: "B", password: "hoops" }, "ip", NOW)).team, "B");
});

test("wrong password, unknown team and missing fields are refused", async () => {
  const { login } = service();
  await assert.rejects(login.login({ team: "A", password: "nope" }, "ip", NOW), e => e instanceof HttpError && e.status === 401);
  await assert.rejects(login.login({ team: "Z", password: "hoops" }, "ip", NOW), e => e.status === 400);
  await assert.rejects(login.login({ team: "A" }, "ip", NOW), e => e.status === 400);
  await assert.rejects(login.login({ team: "A", password: "x".repeat(300) }, "ip", NOW), e => e.status === 400);
});

test("too many attempts from one connection are blocked, others aren't", async () => {
  const { login } = service({ ipLimit: new FakeRateLimit(3) });
  for (let i = 0; i < 3; i++) {
    await assert.rejects(login.login({ team: "A", password: "x" }, "ip", NOW), e => e.status === 401);
  }
  await assert.rejects(login.login({ team: "A", password: "hoops" }, "ip", NOW), e => e.status === 429);
  assert.equal((await login.login({ team: "A", password: "hoops" }, "other-ip", NOW)).team, "A");
});

test("a league-wide flood of wrong passwords locks the league password, not teams' own", async () => {
  const { login, kv } = service({ failureLimit: new FakeRateLimit(4) });
  await kv.put("team-password:B", await PasswordHash.create("b-pass", 1000));
  const before = kv.puts.length;
  for (let i = 0; i < 5; i++) {  // the 5th wrong password goes over the limit of 4
    await assert.rejects(login.login({ team: "A", password: "x" }, `ip${i}`, NOW), e => e.status === 401);
  }
  assert.equal(kv.puts.length - before, 1);  // one write for the lockout, none per attempt
  await assert.rejects(login.login({ team: "A", password: "hoops" }, "new-ip", NOW),
    e => e.status === 429 && /15 minutes/.test(e.message));
  assert.equal((await login.login({ team: "B", password: "b-pass" }, "new-ip", NOW)).team, "B");
});
