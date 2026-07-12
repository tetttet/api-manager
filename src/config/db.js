const { Pool } = require("pg");
const { env } = require("./env");

let pool = null;

function logPoolError(error) {
  console.error("Unexpected PostgreSQL client error:", error.message);
}

function createPoolConfig() {
  const connectionUrl = new URL(env.databaseUrl);
  const sslMode = connectionUrl.searchParams.get("sslmode");
  const useSsl = sslMode !== "disable";

  connectionUrl.searchParams.delete("sslmode");

  return {
    connectionString: connectionUrl.toString(),
    ssl: useSsl ? { rejectUnauthorized: false } : false,
  };
}

function getPool() {
  if (!env.databaseUrl) {
    throw new Error("DATABASE_URL is required to connect to Neon.");
  }

  if (!pool) {
    pool = new Pool(createPoolConfig());

    pool.on("error", logPoolError);
  }

  return pool;
}

function query(text, params) {
  return getPool().query(text, params);
}

module.exports = {
  getPool,
  query,
};
