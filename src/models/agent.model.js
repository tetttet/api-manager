const { query } = require("../config/db");

function mapAgent(row) {
  return {
    id: row.id,
    accountId: row.account_id,
    workspaceId: row.workspace_id,
    name: row.name,
    description: row.description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messages: Number(row.messages || 0),
    errors: Number(row.errors || 0),
    messageProgress: Number(row.message_progress || 0),
    errorProgress: Number(row.error_progress || 0),
    status: row.status,
  };
}

async function listAgents(accountId, workspaceId) {
  const result = await query(
    `
      SELECT *
      FROM agents
      WHERE account_id = $1 AND workspace_id = $2
      ORDER BY created_at DESC
    `,
    [accountId, workspaceId],
  );

  return result.rows.map(mapAgent);
}

async function createAgent({ accountId, workspaceId, name, description }) {
  const result = await query(
    `
      WITH inserted_agent AS (
        INSERT INTO agents (account_id, workspace_id, name, description)
        SELECT $1, w.id, $3, $4
        FROM workspaces w
        WHERE w.account_id = $1 AND w.id = $2
        RETURNING *
      ),
      inserted_state AS (
        INSERT INTO agent_connection_states (agent_id, account_id, workspace_id, state)
        SELECT id, account_id, workspace_id, '{}'::jsonb
        FROM inserted_agent
        RETURNING agent_id
      )
      SELECT *
      FROM inserted_agent
    `,
    [accountId, workspaceId, name, description],
  );

  return result.rows[0] ? mapAgent(result.rows[0]) : null;
}

async function updateAgent(accountId, workspaceId, agentId, { name, description }) {
  const result = await query(
    `
      UPDATE agents
      SET name = $3, description = $4
      WHERE account_id = $1 AND workspace_id = $2 AND id = $5
      RETURNING *
    `,
    [accountId, workspaceId, name, description, agentId],
  );

  return result.rows[0] ? mapAgent(result.rows[0]) : null;
}

async function deleteAgent(accountId, workspaceId, agentId) {
  const result = await query(
    `
      DELETE FROM agents
      WHERE account_id = $1 AND workspace_id = $2 AND id = $3
      RETURNING id
    `,
    [accountId, workspaceId, agentId],
  );

  return result.rowCount > 0;
}

async function getConnectionState(accountId, workspaceId, agentId) {
  const result = await query(
    `
      SELECT a.id, cs.state
      FROM agents a
      LEFT JOIN agent_connection_states cs ON cs.agent_id = a.id
      WHERE a.account_id = $1 AND a.workspace_id = $2 AND a.id = $3
      LIMIT 1
    `,
    [accountId, workspaceId, agentId],
  );

  if (!result.rows[0]) {
    return null;
  }

  return result.rows[0].state || {};
}

async function upsertConnectionState(accountId, workspaceId, agentId, state) {
  const result = await query(
    `
      INSERT INTO agent_connection_states (agent_id, account_id, workspace_id, state)
      SELECT id, account_id, workspace_id, $4::jsonb
      FROM agents
      WHERE account_id = $1 AND workspace_id = $2 AND id = $3
      ON CONFLICT (agent_id)
      DO UPDATE SET
        account_id = EXCLUDED.account_id,
        workspace_id = EXCLUDED.workspace_id,
        state = EXCLUDED.state
      RETURNING state
    `,
    [accountId, workspaceId, agentId, JSON.stringify(state)],
  );

  return result.rows[0]?.state ?? null;
}

module.exports = {
  listAgents,
  createAgent,
  updateAgent,
  deleteAgent,
  getConnectionState,
  upsertConnectionState,
};
