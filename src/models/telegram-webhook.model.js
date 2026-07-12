const { getPool, query } = require("../config/db");

const telegramChannelType = "telegram";
const inboundDirection = "inbound";

function mapTelegramWebhookIntegration(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    accountId: row.account_id,
    workspaceId: row.workspace_id,
    agentId: row.agent_id,
    webhookSecretTokenHash: row.webhook_secret_token_hash,
  };
}

async function getTelegramWebhookIntegration(integrationId) {
  const result = await query(
    `
      SELECT id, account_id, workspace_id, agent_id, webhook_secret_token_hash
      FROM agent_channel_integrations
      WHERE id = $1
        AND channel_type = $2
        AND status = 'connected'
      LIMIT 1
    `,
    [integrationId, telegramChannelType],
  );

  return mapTelegramWebhookIntegration(result.rows[0]);
}

async function insertTelegramUpdate(client, integration, updateId, rawUpdate) {
  const result = await client.query(
    `
      INSERT INTO telegram_updates (
        account_id,
        workspace_id,
        agent_id,
        integration_id,
        telegram_update_id,
        raw_update
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb)
      ON CONFLICT (integration_id, telegram_update_id) DO NOTHING
      RETURNING id
    `,
    [
      integration.accountId,
      integration.workspaceId,
      integration.agentId,
      integration.id,
      updateId,
      JSON.stringify(rawUpdate),
    ],
  );

  return result.rows[0]?.id ?? null;
}

async function markTelegramUpdateProcessed(client, updateRowId, status) {
  await client.query(
    `
      UPDATE telegram_updates
      SET status = $2, processed_at = NOW()
      WHERE id = $1
    `,
    [updateRowId, status],
  );
}

async function getTelegramInboundMessageForUpdate(
  client,
  integrationId,
  telegramUpdateId,
) {
  const result = await client.query(
    `
      SELECT
        tu.id AS update_row_id,
        m.id AS message_id,
        m.contact_id,
        m.conversation_id
      FROM telegram_updates tu
      JOIN agent_channel_messages m
        ON m.integration_id = tu.integration_id
       AND m.external_update_id = tu.telegram_update_id
       AND m.direction = $3
      WHERE tu.integration_id = $1
        AND tu.telegram_update_id = $2
      LIMIT 1
    `,
    [integrationId, telegramUpdateId, inboundDirection],
  );

  const row = result.rows[0];

  if (!row) {
    return null;
  }

  return {
    updateRowId: row.update_row_id,
    messageId: row.message_id,
    contactId: row.contact_id,
    conversationId: row.conversation_id,
  };
}

async function touchIntegrationUpdateReceivedAt(client, integrationId) {
  await client.query(
    `
      UPDATE agent_channel_integrations
      SET last_update_received_at = NOW()
      WHERE id = $1
    `,
    [integrationId],
  );
}

async function upsertTelegramContact(client, integration, contact, seenAt) {
  const result = await client.query(
    `
      INSERT INTO agent_channel_contacts (
        account_id,
        workspace_id,
        agent_id,
        integration_id,
        channel_type,
        external_contact_id,
        display_name,
        username,
        first_name,
        last_name,
        language_code,
        profile,
        first_seen_at,
        last_seen_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, $11, $12::jsonb, $13, $13
      )
      ON CONFLICT (integration_id, external_contact_id)
      DO UPDATE SET
        display_name = EXCLUDED.display_name,
        username = EXCLUDED.username,
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        language_code = EXCLUDED.language_code,
        profile = EXCLUDED.profile,
        last_seen_at = GREATEST(
          agent_channel_contacts.last_seen_at,
          EXCLUDED.last_seen_at
        )
      RETURNING id
    `,
    [
      integration.accountId,
      integration.workspaceId,
      integration.agentId,
      integration.id,
      telegramChannelType,
      contact.externalContactId,
      contact.displayName,
      contact.username,
      contact.firstName,
      contact.lastName,
      contact.languageCode,
      JSON.stringify(contact.profile),
      seenAt,
    ],
  );

  return result.rows[0].id;
}

async function upsertTelegramConversation(
  client,
  integration,
  contactId,
  conversation,
  lastMessageAt,
) {
  const result = await client.query(
    `
      INSERT INTO agent_channel_conversations (
        account_id,
        workspace_id,
        agent_id,
        integration_id,
        contact_id,
        channel_type,
        external_conversation_id,
        conversation_type,
        title,
        metadata,
        last_message_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11)
      ON CONFLICT (integration_id, external_conversation_id)
      DO UPDATE SET
        contact_id = EXCLUDED.contact_id,
        conversation_type = EXCLUDED.conversation_type,
        title = EXCLUDED.title,
        metadata = EXCLUDED.metadata,
        last_message_at = GREATEST(
          COALESCE(agent_channel_conversations.last_message_at, EXCLUDED.last_message_at),
          EXCLUDED.last_message_at
        )
      RETURNING id
    `,
    [
      integration.accountId,
      integration.workspaceId,
      integration.agentId,
      integration.id,
      contactId,
      telegramChannelType,
      conversation.externalConversationId,
      conversation.conversationType,
      conversation.title,
      JSON.stringify(conversation.metadata),
      lastMessageAt,
    ],
  );

  return result.rows[0].id;
}

async function insertTelegramMessage(
  client,
  integration,
  contactId,
  conversationId,
  updateId,
  message,
) {
  const result = await client.query(
    `
      INSERT INTO agent_channel_messages (
        account_id,
        workspace_id,
        agent_id,
        integration_id,
        contact_id,
        conversation_id,
        channel_type,
        direction,
        external_message_id,
        external_update_id,
        message_type,
        text,
        payload,
        sent_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, $11, $12, $13::jsonb, $14
      )
      ON CONFLICT (conversation_id, direction, external_message_id) DO NOTHING
      RETURNING id
    `,
    [
      integration.accountId,
      integration.workspaceId,
      integration.agentId,
      integration.id,
      contactId,
      conversationId,
      telegramChannelType,
      inboundDirection,
      message.externalMessageId,
      updateId,
      message.messageType,
      message.text,
      JSON.stringify(message.payload),
      message.sentAt,
    ],
  );

  return result.rows[0]?.id ?? null;
}

async function incrementAgentMessageCount(client, integration) {
  await client.query(
    `
      UPDATE agents
      SET messages = messages + 1
      WHERE account_id = $1 AND workspace_id = $2 AND id = $3
    `,
    [integration.accountId, integration.workspaceId, integration.agentId],
  );
}

async function saveTelegramUpdate({ integration, normalizedUpdate, rawUpdate }) {
  const pool = getPool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const updateRowId = await insertTelegramUpdate(
      client,
      integration,
      normalizedUpdate.updateId,
      rawUpdate,
    );

    if (!updateRowId) {
      const existingMessage = await getTelegramInboundMessageForUpdate(
        client,
        integration.id,
        normalizedUpdate.updateId,
      );

      await client.query("COMMIT");
      return {
        duplicate: true,
        status: "duplicate",
        messageCreated: false,
        updateRowId: existingMessage?.updateRowId || null,
        contactId: existingMessage?.contactId || null,
        conversationId: existingMessage?.conversationId || null,
        messageId: existingMessage?.messageId || null,
      };
    }

    await touchIntegrationUpdateReceivedAt(client, integration.id);

    if (!normalizedUpdate.message) {
      await markTelegramUpdateProcessed(client, updateRowId, "ignored");
      await client.query("COMMIT");

      return {
        duplicate: false,
        status: "ignored",
        messageCreated: false,
        updateRowId,
        contactId: null,
        conversationId: null,
        messageId: null,
      };
    }

    const contactId = await upsertTelegramContact(
      client,
      integration,
      normalizedUpdate.contact,
      normalizedUpdate.message.sentAt,
    );
    const conversationId = await upsertTelegramConversation(
      client,
      integration,
      contactId,
      normalizedUpdate.conversation,
      normalizedUpdate.message.sentAt,
    );
    const messageId = await insertTelegramMessage(
      client,
      integration,
      contactId,
      conversationId,
      normalizedUpdate.updateId,
      normalizedUpdate.message,
    );
    const messageCreated = Boolean(messageId);

    if (messageCreated) {
      await incrementAgentMessageCount(client, integration);
    }

    await markTelegramUpdateProcessed(client, updateRowId, "processed");
    await client.query("COMMIT");

    return {
      duplicate: false,
      status: "processed",
      messageCreated,
      updateRowId,
      contactId,
      conversationId,
      messageId,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  getTelegramWebhookIntegration,
  saveTelegramUpdate,
};
