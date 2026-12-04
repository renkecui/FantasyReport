import assert from "node:assert/strict";
import { test } from "node:test";
import { UpdateTrigger } from "../src/update-trigger.js";

const ENV = { GITHUB_TOKEN: "t0ken", GITHUB_REPO: "me/FantasyReport" };

// Like Cloudflare's fetch, it refuses to run as a method of another object ("Illegal invocation").
function fakeFetch(status = 204) {
  const calls = [];
  const fn = async function (url, init) {
    if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
    calls.push({ url, init });
    return new Response(status === 204 ? null : "nope", { status });
  };
  return { fn, calls };
}

test("due from 8 AM to 1:30 AM New York time, in winter and summer", () => {
  const due = (iso) => UpdateTrigger.isDue(new Date(iso));
  // Winter (EST, UTC-5)
  assert.equal(due("2026-11-11T12:50:00Z"), false);  // 7:50 AM
  assert.equal(due("2026-11-11T13:00:00Z"), true);   // 8:00 AM
  assert.equal(due("2026-11-11T20:10:00Z"), true);   // 3:10 PM
  assert.equal(due("2026-11-12T04:50:00Z"), true);   // 11:50 PM
  assert.equal(due("2026-11-12T05:00:00Z"), true);   // midnight
  assert.equal(due("2026-11-12T06:30:00Z"), true);   // 1:30 AM
  assert.equal(due("2026-11-12T06:40:00Z"), false);  // 1:40 AM
  // Summer (EDT, UTC-4)
  assert.equal(due("2027-04-01T11:50:00Z"), false);  // 7:50 AM
  assert.equal(due("2027-04-01T12:00:00Z"), true);   // 8:00 AM
  assert.equal(due("2027-04-02T05:30:00Z"), true);   // 1:30 AM
  assert.equal(due("2027-04-02T05:40:00Z"), false);  // 1:40 AM
  assert.equal(due("2027-04-02T06:30:00Z"), false);  // 2:30 AM (the cron still fires at 6 UTC)
});

test("starts the workflow on main with the token", async () => {
  const { fn, calls } = fakeFetch();
  assert.equal(await new UpdateTrigger(ENV, fn).run(new Date("2026-11-11T15:00:00Z")), "started");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.github.com/repos/me/FantasyReport/actions/workflows/update.yml/dispatches");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer t0ken");
  assert.deepEqual(JSON.parse(calls[0].init.body), { ref: "main" });
});

test("does nothing outside the active hours or without a token", async () => {
  const { fn, calls } = fakeFetch();
  assert.equal(await new UpdateTrigger(ENV, fn).run(new Date("2026-11-11T09:00:00Z")), "not due");
  assert.equal(await new UpdateTrigger({ GITHUB_REPO: "me/r" }, fn).run(new Date("2026-11-11T15:00:00Z")), "no token");
  assert.equal(calls.length, 0);
});

test("a refusal from GitHub is an error, so it shows in the Worker's logs", async () => {
  const { fn } = fakeFetch(401);
  await assert.rejects(new UpdateTrigger(ENV, fn).run(new Date("2026-11-11T15:00:00Z")), /HTTP 401/);
});
