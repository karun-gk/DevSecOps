const { createApp } = require("./app");
const { createPool } = require("./db");

const port = Number(process.env.PORT || 3000);
const pool = createPool();
const server = createApp(pool).listen(port, "0.0.0.0", () => {
  console.log(`API listening on port ${port}`);
});

function shutdown(signal) {
  console.log(`${signal} received; shutting down`);
  server.close(async (error) => {
    if (error) {
      console.error("HTTP server shutdown failed:", error.message);
      process.exitCode = 1;
    }
    await pool.end();
    process.exit();
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
