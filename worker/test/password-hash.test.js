import assert from "node:assert/strict";
import { test } from "node:test";
import { PasswordHash } from "../src/password-hash.js";

test("a hash verifies its password and nothing else", async () => {
  const hash = await PasswordHash.create("abcde-fghjk", 1000);
  assert.match(hash, /^pbkdf2\$1000\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]{43}$/);
  assert.equal(await PasswordHash.verify("abcde-fghjk", hash), true);
  assert.equal(await PasswordHash.verify("abcde-fghjx", hash), false);
});

test("the same password hashes differently each time (random salt)", async () => {
  assert.notEqual(await PasswordHash.create("pw", 1000), await PasswordHash.create("pw", 1000));
});

test("the default uses 10,000 iterations", async () => {
  assert.equal((await PasswordHash.create("pw")).split("$")[1], "10000");
});

test("malformed or oversized hashes never match", async () => {
  const hash = await PasswordHash.create("pw", 1000);
  const [, , salt, h] = hash.split("$");
  for (const bad of [null, "", "pw", `sha1$1000$${salt}$${h}`, `pbkdf2$abc$${salt}$${h}`,
    `pbkdf2$200000$${salt}$${h}`, `pbkdf2$1000$${salt}$${h}x`, `pbkdf2$1000$!!$${h}`, `pbkdf2$1000$${salt}`]) {
    assert.equal(await PasswordHash.verify("pw", bad), false, String(bad));
  }
  await assert.rejects(PasswordHash.create("pw", 500_000));
});
