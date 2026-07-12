const { query } = require("../config/db");

const telegramChannelType = "telegram";
const inboundDirection = "inbound";
const outboundDirection = "outbound";

function mapReplyContext(row) {
  if (!row) {
    return null;
  }

  return {
    integration: {
      id: row.integration_id,
      accountId: row.account_id,
      workspaceId: row.workspace_id,
      agentId: row.agent_id,
      encryptedToken: {
        ciphertext: row.encrypted_access_token,
        iv: row.access_token_iv,
        authTag: row.access_token_auth_tag,
      },
    },
    agent: {
      id: row.agent_id,
      name: row.agent_name,
      description: row.agent_description,
      status: row.agent_status,
    },
    conversation: {
      id: row.conversation_id,
      contactId: row.conversation_contact_id,
      externalConversationId: row.external_conversation_id,
      conversationType: row.conversation_type,
      title: row.conversation_title,
      metadata: row.conversation_metadata || {},
    },
    inboundMessage: {
      id: row.inbound_message_id,
      contactId: row.inbound_contact_id,
      externalMessageId: row.inbound_external_message_id,
      externalUpdateId: row.inbound_external_update_id,
      messageType: row.inbound_message_type,
      text: row.inbound_text,
      payload: row.inbound_payload || {},
      sentAt: row.inbound_sent_at,
      createdAt: row.inbound_created_at,
    },
    connectionState: row.connection_state || {},
  };
}

function mapConversationMessage(row) {
  return {
    id: row.id,
    direction: row.direction,
    messageType: row.message_type,
    text: row.text,
    sentAt: row.sent_at,
    createdAt: row.created_at,
  };
}

function mapGeneralKnowledgeSource(row) {
  return {
    id: row.id,
    knowledgeBaseName: row.knowledge_base_name,
    type: row.type,
    name: row.name,
    mode: row.mode,
    data: row.data || {},
    cloudinaryUrl: row.cloudinary_url,
  };
}

function mapKnowledgeTable(row) {
  return {
    id: row.id,
    name: row.name,
    sheetName: row.sheet_name,
    groupByColumnId: row.group_by_column_id,
    columns: row.columns || [],
    rows: row.rows || [],
  };
}

async function getTelegramAiReplyContext({
  integrationId,
  conversationId,
  inboundMessageId,
}) {
  const result = await query(
    `
      SELECT
        i.id AS integration_id,
        i.account_id,
        i.workspace_id,
        i.agent_id,
        i.encrypted_access_token,
        i.access_token_iv,
        i.access_token_auth_tag,
        a.name AS agent_name,
        a.description AS agent_description,
        a.status AS agent_status,
        c.id AS conversation_id,
        c.contact_id AS conversation_contact_id,
        c.external_conversation_id,
        c.conversation_type,
        c.title AS conversation_title,
        c.metadata AS conversation_metadata,
        m.id AS inbound_message_id,
        m.contact_id AS inbound_contact_id,
        m.external_message_id AS inbound_external_message_id,
        m.external_update_id AS inbound_external_update_id,
        m.message_type AS inbound_message_type,
        m.text AS inbound_text,
        m.payload AS inbound_payload,
        m.sent_at AS inbound_sent_at,
        m.created_at AS inbound_created_at,
        cs.state AS connection_state
      FROM agent_channel_messages m
      JOIN agent_channel_conversations c
        ON c.id = m.conversation_id
      JOIN agent_channel_integrations i
        ON i.id = m.integration_id
      JOIN agents a
        ON a.id = m.agent_id
       AND a.account_id = m.account_id
       AND a.workspace_id = m.workspace_id
      LEFT JOIN agent_connection_states cs
        ON cs.agent_id = a.id
       AND cs.account_id = a.account_id
       AND cs.workspace_id = a.workspace_id
      WHERE i.id = $1
        AND c.id = $2
        AND m.id = $3
        AND i.channel_type = $4
        AND i.status = 'connected'
        AND m.direction = $5
      LIMIT 1
    `,
    [
      integrationId,
      conversationId,
      inboundMessageId,
      telegramChannelType,
      inboundDirection,
    ],
  );

  return mapReplyContext(result.rows[0]);
}

async function listConversationMessages(conversationId, limit) {
  const result = await query(
    `
      SELECT *
      FROM (
        SELECT id, direction, message_type, text, sent_at, created_at
        FROM agent_channel_messages
        WHERE conversation_id = $1
        ORDER BY COALESCE(sent_at, created_at) DESC, created_at DESC
        LIMIT $2
      ) recent_messages
      ORDER BY COALESCE(sent_at, created_at) ASC, created_at ASC
    `,
    [conversationId, limit],
  );

  return result.rows.map(mapConversationMessage);
}

async function hasOutboundReplyForInboundMessage(conversationId, inboundMessageId) {
  const result = await query(
    `
      SELECT id
      FROM agent_channel_messages
      WHERE conversation_id = $1
        AND direction = $2
        AND payload ->> 'replyToInboundMessageId' = $3
      LIMIT 1
    `,
    [conversationId, outboundDirection, inboundMessageId],
  );

  return result.rowCount > 0;
}

async function listGeneralKnowledgeSourcesByIds(accountId, workspaceId, sourceIds) {
  if (sourceIds.length === 0) {
    return [];
  }

  const result = await query(
    `
      SELECT
        s.id,
        kb.name AS knowledge_base_name,
        s.type,
        s.name,
        s.mode,
        s.data,
        s.cloudinary_url
      FROM knowledge_sources s
      JOIN knowledge_bases kb ON kb.id = s.knowledge_base_id
      WHERE kb.account_id = $1
        AND kb.workspace_id = $2
        AND s.id = ANY($3::uuid[])
        AND s.status = 'ready'
      ORDER BY s.created_at ASC
    `,
    [accountId, workspaceId, sourceIds],
  );

  return result.rows.map(mapGeneralKnowledgeSource);
}

async function listKnowledgeTablesByIds(accountId, workspaceId, tableIds) {
  if (tableIds.length === 0) {
    return [];
  }

  const result = await query(
    `
      SELECT id, name, sheet_name, group_by_column_id, columns, rows
      FROM knowledge_tables
      WHERE account_id = $1
        AND workspace_id = $2
        AND id = ANY($3::uuid[])
      ORDER BY created_at ASC
    `,
    [accountId, workspaceId, tableIds],
  );

  return result.rows.map(mapKnowledgeTable);
}

async function insertOutboundTelegramMessage({
  context,
  telegramMessage,
  text,
  aiMetadata,
}) {
  const result = await query(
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
        $9, NULL, 'text', $10, $11::jsonb, $12
      )
      ON CONFLICT (conversation_id, direction, external_message_id) DO NOTHING
      RETURNING id
    `,
    [
      context.integration.accountId,
      context.integration.workspaceId,
      context.integration.agentId,
      context.integration.id,
      context.inboundMessage.contactId || context.conversation.contactId,
      context.conversation.id,
      telegramChannelType,
      outboundDirection,
      telegramMessage.messageId,
      text,
      JSON.stringify({
        provider: "telegram",
        telegramMessage: telegramMessage.rawMessage,
        replyToInboundMessageId: context.inboundMessage.id,
        replyToExternalMessageId: context.inboundMessage.externalMessageId,
        ai: aiMetadata,
      }),
      telegramMessage.sentAt,
    ],
  );

  const messageId = result.rows[0]?.id ?? null;

  if (messageId) {
    await query(
      `
        UPDATE agent_channel_conversations
        SET last_message_at = GREATEST(
          COALESCE(last_message_at, $2),
          $2
        )
        WHERE id = $1
      `,
      [context.conversation.id, telegramMessage.sentAt],
    );
  }

  return messageId;
}

module.exports = {
  getTelegramAiReplyContext,
  hasOutboundReplyForInboundMessage,
  insertOutboundTelegramMessage,
  listConversationMessages,
  listGeneralKnowledgeSourcesByIds,
  listKnowledgeTablesByIds,
};
