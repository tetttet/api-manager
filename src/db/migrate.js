const fs = require("fs");
const path = require("path");
const { getPool } = require("../config/db");

async function migrate() {
  const schemaPath = path.join(__dirname, "schema.sql");
  const schemaSql = fs.readFileSync(schemaPath, "utf8");
  const pool = getPool();

  await pool.query(schemaSql);
  await pool.end();
  console.log("Database schema is ready.");
}

migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
