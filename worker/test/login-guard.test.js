import assert from "node:assert/strict";
import { test } from "node:test";
import { LoginGuard } from "../src/login-guard.js";
import { FakeKv } from "./fake-kv.js";
import { FakeRateLimit } from "./fake-rate-limit.js";

test("each connection gets a few tries, counted by the rate-limit binding", async () => {
  const ipLimit = new FakeRateLimit(2);
  const guard = new LoginGuard({ ipLimit, failureLimit: new FakeRateLimit(10), kv: new FakeKv() });
  assert.equal(await guard.allowVisitor("1.2.3.4"), true);
  assert.equal(await guard.allowVisitor("1.2.3.4"), true);
  assert.equal(await guard.allowVisitor("1.2.3.4"), false);
  assert.equal(await guard.allowVisitor("5.6.7.8"), true);
});

test("IPv6 addresses count by their /64 network", () => {
  assert.equal(LoginGuard.visitorKey("2001:db8:1:2:aaaa::1"), "2001:db8:1:2::/64");
  assert.equal(LoginGuard.visitorKey("2001:0db8:0001:0002:bbbb:cccc:dddd:eeee"), "2001:db8:1:2::/64");
  assert.equal(LoginGuard.visitorKey("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(LoginGuard.visitorKey("::1"), "0:0:0:0::/64");
  assert.equal(LoginGuard.visitorKey("9.9.9.9"), "9.9.9.9");
  assert.equal(LoginGuard.visitorKey(null), "unknown");
});

test("too many wrong passwords lock the league password with a single KV write", async () => {
  const kv = new FakeKv();
  const guard = new LoginGuard({ ipLimit: new FakeRateLimit(99), failureLimit: new FakeRateLimit(3), kv });
  for (let i = 0; i < 3; i++) await guard.recordFailure(1000);
  assert.equal(await guard.leagueLocked(), false);
  assert.equal(kv.puts.length, 0);
  for (let i = 0; i < 5; i++) await guard.recordFailure(1000);
  assert.equal(await guard.leagueLocked(), true);
  assert.deepEqual(kv.puts, [{ key: "login-lockout", options: { expirationTtl: 900 } }]);
});

test("missing bindings fail closed", async () => {
  const guard = new LoginGuard({ kv: new FakeKv() });
  await assert.rejects(guard.allowVisitor("1.2.3.4"), /LOGIN_IP_LIMIT/);
  await assert.rejects(guard.recordFailure(), /LOGIN_FAILURE_LIMIT/);
});
