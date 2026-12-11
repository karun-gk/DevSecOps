const express = require("express");
const helmet = require("helmet");

function createApp(pool) {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());

  app.get("/healthz", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  app.get("/readyz", async (_request, response) => {
    try {
      await pool.query("SELECT 1");
      response.status(200).json({ status: "ready" });
    } catch (error) {
      console.error("Readiness check failed:", error.message);
      response.status(503).json({ status: "unavailable" });
    }
  });

  app.get("/api/posts", async (_request, response) => {
    try {
      const { rows } = await pool.query(
        "SELECT id, title, summary, category, published_at FROM posts ORDER BY published_at DESC, id DESC",
      );
      response.json({ posts: rows });
    } catch (error) {
      console.error("Could not load posts:", error.message);
      response.status(500).json({ error: "Internal server error" });
    }
  });

  app.use((_request, response) => {
    response.status(404).json({ error: "Not found" });
  });

  app.use((error, _request, response, _next) => {
    console.error("Unhandled request error:", error.message);
    response.status(500).json({ error: "Internal server error" });
  });

  return app;
}

module.exports = { createApp };
