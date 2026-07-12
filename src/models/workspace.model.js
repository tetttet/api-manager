const { query } = require("../config/db");

function mapWorkspace(row) {
  return {
    id: row.id,
    accountId: row.account_id,
    name: row.name,
    businessType: row.business_type,
    source: row.source,
    profile: row.profile || {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listWorkspaces(accountId) {
  const result = await query(
    `
      SELECT *
      FROM workspaces
      WHERE account_id = $1
      ORDER BY created_at ASC
    `,
    [accountId],
  );

  return result.rows.map(mapWorkspace);
}

async function getWorkspace(accountId, workspaceId) {
  const result = await query(
    `
      SELECT *
      FROM workspaces
      WHERE account_id = $1 AND id = $2
      LIMIT 1
    `,
    [accountId, workspaceId],
  );

  return result.rows[0] ? mapWorkspace(result.rows[0]) : null;
}

async function createWorkspace({
  accountId,
  name,
  businessType,
  source,
  profile,
}) {
  const result = await query(
    `
      INSERT INTO workspaces (account_id, name, business_type, source, profile)
      VALUES ($1, $2, $3, $4, $5::jsonb)
      RETURNING *
    `,
    [accountId, name, businessType, source, JSON.stringify(profile || {})],
  );

  return mapWorkspace(result.rows[0]);
}

async function updateWorkspace(
  accountId,
  workspaceId,
  { name, businessType, source, profile },
) {
  const result = await query(
    `
      UPDATE workspaces
      SET
        name = $3,
        business_type = $4,
        source = $5,
        profile = $6::jsonb
      WHERE account_id = $1 AND id = $2
      RETURNING *
    `,
    [
      accountId,
      workspaceId,
      name,
      businessType,
      source,
      JSON.stringify(profile || {}),
    ],
  );

  return result.rows[0] ? mapWorkspace(result.rows[0]) : null;
}

module.exports = {
  listWorkspaces,
  getWorkspace,
  createWorkspace,
  updateWorkspace,
};
