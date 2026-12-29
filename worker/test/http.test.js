import assert from "node:assert/strict";
import { test } from "node:test";
import { Http } from "../src/http.js";

const post = (body, headers) => new Request("https://x.example/", { method: "POST", body, headers, duplex: "half" });

test("a too-big Content-Length is refused before the body is read", async () => {
  let read = false;
  const req = {
    headers: new Headers({ "Content-Type": "application/json", "Content-Length": "999999" }),
    get body() { read = true; return null; },
  };
  await assert.rejects(Http.body(req), e => e.status === 413);
  assert.equal(read, false);
});

test("a body sent without Content-Length is cut off past 4 KB", async () => {
  const chunk = new TextEncoder().encode("x".repeat(1024));
  let sent = 0;
  const body = new ReadableStream({ pull(c) { sent++; c.enqueue(chunk); } });
  await assert.rejects(Http.body(post(body, { "Content-Type": "application/json" })), e => e.status === 413);
  assert.ok(sent <= 6);
});

test("JSON objects are returned; anything else is null; wrong types are 415", async () => {
  const json = { "Content-Type": "application/json" };
  assert.deepEqual(await Http.body(post('{"a":1}', json)), { a: 1 });
  assert.equal(await Http.body(post("nope", json)), null);
  assert.equal(await Http.body(post("null", json)), null);
  await assert.rejects(Http.body(post('{"a":1}', { "Content-Type": "application/x-www-form-urlencoded" })), e => e.status === 415);
});
