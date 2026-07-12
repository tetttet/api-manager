const { query } = require("../config/db");

function mapKnowledgeBase(row) {
  return {
    id: row.id,
    accountId: row.account_id,
    workspaceId: row.workspace_id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function listKnowledgeBases(accountId, workspaceId) {
  const result = await query(
    `
      SELECT id, account_id, workspace_id, name, created_at, updated_at
      FROM knowledge_bases
      WHERE account_id = $1 AND workspace_id = $2
      ORDER BY created_at ASC
    `,
    [accountId, workspaceId],
  );

  return result.rows.map(mapKnowledgeBase);
}

async function createKnowledgeBase({ accountId, workspaceId, name }) {
  const result = await query(
    `
      INSERT INTO knowledge_bases (account_id, workspace_id, name)
      SELECT $1, w.id, $3
      FROM workspaces w
      WHERE w.account_id = $1 AND w.id = $2
      RETURNING id, account_id, workspace_id, name, created_at, updated_at
    `,
    [accountId, workspaceId, name],
  );

  return result.rows[0] ? mapKnowledgeBase(result.rows[0]) : null;
}

async function updateKnowledgeBase(accountId, workspaceId, id, { name }) {
  const result = await query(
    `
      UPDATE knowledge_bases
      SET name = $4
      WHERE account_id = $1 AND workspace_id = $2 AND id = $3
      RETURNING id, account_id, workspace_id, name, created_at, updated_at
    `,
    [accountId, workspaceId, id, name],
  );

  return result.rows[0] ? mapKnowledgeBase(result.rows[0]) : null;
}

async function deleteKnowledgeBase(accountId, workspaceId, id) {
  const result = await query(
    `
      DELETE FROM knowledge_bases
      WHERE account_id = $1 AND workspace_id = $2 AND id = $3
      RETURNING id
    `,
    [accountId, workspaceId, id],
  );

  return result.rowCount > 0;
}

module.exports = {
  listKnowledgeBases,
  createKnowledgeBase,
  updateKnowledgeBase,
  deleteKnowledgeBase,
};
