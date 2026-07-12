const { query } = require("../config/db");

const telegramChannelType = "telegram";

function mapAgentChannelIntegration(row) {
  return {
    channelType: row.channel_type,
    status: row.status,
    botUsername: row.bot_username,
    botDisplayName: row.bot_display_name,
    tokenConfigured: Boolean(row.encrypted_access_token),
    webhookStatus: row.webhook_status || "not_configured",
    webhookRegisteredAt: row.webhook_registered_at,
    webhookLastError: row.webhook_last_error,
    lastUpdateReceivedAt: row.last_update_received_at,
    connectedAt: row.connected_at,
  };
}

function mapTelegramIntegrationRecord(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    accountId: row.account_id,
    workspaceId: row.workspace_id,
    agentId: row.agent_id,
    channelType: row.channel_type,
    status: row.status,
    webhookSecretTokenHash: row.webhook_secret_token_hash,
    encryptedToken: {
      ciphertext: row.encrypted_access_token,
      iv: row.access_token_iv,
      authTag: row.access_token_auth_tag,
    },
    channel: mapAgentChannelIntegration(row),
  };
}

async function agentExists(accountId, workspaceId, agentId) {
  const result = await query(
    `
      SELECT id
      FROM agents
      WHERE account_id = $1 AND workspace_id = $2 AND id = $3
      LIMIT 1
    `,
    [accountId, workspaceId, agentId],
  );

  return result.rowCount > 0;
}

async function listAgentChannelIntegrations(accountId, workspaceId, agentId) {
  const hasAgent = await agentExists(accountId, workspaceId, agentId);

  if (!hasAgent) {
    return null;
  }

  const result = await query(
    `
      SELECT *
      FROM agent_channel_integrations
      WHERE account_id = $1 AND workspace_id = $2 AND agent_id = $3
      ORDER BY created_at ASC
    `,
    [accountId, workspaceId, agentId],
  );

  return result.rows.map(mapAgentChannelIntegration);
}

async function upsertTelegramIntegration({
  accountId,
  workspaceId,
  agentId,
  encryptedToken,
  telegramBot,
}) {
  const settings = {
    canJoinGroups: telegramBot.canJoinGroups,
    canReadAllGroupMessages: telegramBot.canReadAllGroupMessages,
    supportsInlineQueries: telegramBot.supportsInlineQueries,
  };
  const result = await query(
    `
      INSERT INTO agent_channel_integrations (
        account_id,
        workspace_id,
        agent_id,
        channel_type,
        status,
        encrypted_access_token,
        access_token_iv,
        access_token_auth_tag,
        external_bot_id,
        bot_username,
        bot_display_name,
        settings,
        connected_at
      )
      SELECT
        account_id,
        workspace_id,
        id,
        $4,
        'connected',
        $5,
        $6,
        $7,
        $8,
        $9,
        $10,
        $11::jsonb,
        NOW()
      FROM agents
      WHERE account_id = $1 AND workspace_id = $2 AND id = $3
      ON CONFLICT (agent_id, channel_type)
      DO UPDATE SET
        account_id = EXCLUDED.account_id,
        workspace_id = EXCLUDED.workspace_id,
        status = EXCLUDED.status,
        encrypted_access_token = EXCLUDED.encrypted_access_token,
        access_token_iv = EXCLUDED.access_token_iv,
        access_token_auth_tag = EXCLUDED.access_token_auth_tag,
        external_bot_id = EXCLUDED.external_bot_id,
        bot_username = EXCLUDED.bot_username,
        bot_display_name = EXCLUDED.bot_display_name,
        settings = EXCLUDED.settings,
        connected_at = EXCLUDED.connected_at
      RETURNING *
    `,
    [
      accountId,
      workspaceId,
      agentId,
      telegramChannelType,
      encryptedToken.ciphertext,
      encryptedToken.iv,
      encryptedToken.authTag,
      telegramBot.botId,
      telegramBot.username,
      telegramBot.displayName,
      JSON.stringify(settings),
    ],
  );

  return mapTelegramIntegrationRecord(result.rows[0]);
}

async function prepareTelegramWebhookRegistration({
  accountId,
  workspaceId,
  agentId,
  integrationId,
  webhookUrl,
  webhookSecretTokenHash,
}) {
  const result = await query(
    `
      UPDATE agent_channel_integrations
      SET
        webhook_status = 'pending',
        webhook_url = $5,
        webhook_secret_token_hash = $6,
        webhook_registered_at = NULL,
        webhook_last_error = NULL,
        webhook_last_error_at = NULL
      WHERE account_id = $1
        AND workspace_id = $2
        AND agent_id = $3
        AND id = $4
        AND channel_type = $7
      RETURNING *
    `,
    [
      accountId,
      workspaceId,
      agentId,
      integrationId,
      webhookUrl,
      webhookSecretTokenHash,
      telegramChannelType,
    ],
  );

  return mapTelegramIntegrationRecord(result.rows[0]);
}

async function markTelegramWebhookRegistered(integrationId) {
  const result = await query(
    `
      UPDATE agent_channel_integrations
      SET
        webhook_status = 'registered',
        webhook_registered_at = NOW(),
        webhook_last_error = NULL,
        webhook_last_error_at = NULL
      WHERE id = $1 AND channel_type = $2
      RETURNING *
    `,
    [integrationId, telegramChannelType],
  );

  return result.rows[0] ? mapAgentChannelIntegration(result.rows[0]) : null;
}

async function markTelegramWebhookFailed(integrationId, errorMessage) {
  const result = await query(
    `
      UPDATE agent_channel_integrations
      SET
        webhook_status = 'failed',
        webhook_last_error = $2,
        webhook_last_error_at = NOW()
      WHERE id = $1 AND channel_type = $3
      RETURNING *
    `,
    [integrationId, errorMessage, telegramChannelType],
  );

  return result.rows[0] ? mapAgentChannelIntegration(result.rows[0]) : null;
}

async function getAgentTelegramIntegration(accountId, workspaceId, agentId) {
  const result = await query(
    `
      SELECT *
      FROM agent_channel_integrations
      WHERE account_id = $1
        AND workspace_id = $2
        AND agent_id = $3
        AND channel_type = $4
      LIMIT 1
    `,
    [accountId, workspaceId, agentId, telegramChannelType],
  );

  return mapTelegramIntegrationRecord(result.rows[0]);
}

async function deleteAgentChannelIntegration(
  accountId,
  workspaceId,
  agentId,
  channelType,
) {
  const hasAgent = await agentExists(accountId, workspaceId, agentId);

  if (!hasAgent) {
    return null;
  }

  await query(
    `
      DELETE FROM agent_channel_integrations
      WHERE account_id = $1
        AND workspace_id = $2
        AND agent_id = $3
        AND channel_type = $4
    `,
    [accountId, workspaceId, agentId, channelType],
  );

  return true;
}

module.exports = {
  deleteAgentChannelIntegration,
  getAgentTelegramIntegration,
  listAgentChannelIntegrations,
  markTelegramWebhookFailed,
  markTelegramWebhookRegistered,
  prepareTelegramWebhookRegistration,
  upsertTelegramIntegration,
};
