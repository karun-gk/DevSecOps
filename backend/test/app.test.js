const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { createApp } = require("../src/app");

let server;
let origin;
let failPosts = false;
const samplePosts = [{
  id: 1,
  title: "Secure by default",
  summary: "A sample post",
  category: "Security",
  published_at: "2026-02-14",
}];

before(async () => {
  const pool = {
    query: async (sql) => {
      if (sql === "SELECT 1") return { rows: [{ "?column?": 1 }] };
      if (failPosts) throw new Error("database unavailable");
      return { rows: samplePosts };
    },
  };
  server = createApp(pool).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test("health endpoint returns an OK status and security headers", async () => {
  const response = await fetch(`${origin}/healthz`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
  assert.equal(response.headers.get("x-powered-by"), null);
  assert.ok(response.headers.get("content-security-policy"));
});

test("posts endpoint returns only the published portfolio entries", async () => {
  const response = await fetch(`${origin}/api/posts`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { posts: samplePosts });
});

test("unknown routes return a JSON 404", async () => {
  const response = await fetch(`${origin}/not-a-route`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "Not found" });
});

test("database failures return a generic server error", async () => {
  failPosts = true;
  const response = await fetch(`${origin}/api/posts`);
  failPosts = false;
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Internal server error" });
});
