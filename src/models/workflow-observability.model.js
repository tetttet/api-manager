const { query } = require("../config/db");

function toNumber(value) {
  return Number(value || 0);
}

function mapAiRun(row) {
  return {
    id: row.id,
    runType: row.run_type,
    status: row.status,
    provider: row.provider,
    model: row.model,
    jobId: row.job_id,
    completionId: row.completion_id,
    agentId: row.agent_id,
    agentName: row.agent_name,
    conversationId: row.conversation_id,
    conversationTitle: row.conversation_title,
    contactDisplayName: row.contact_display_name,
    contactUsername: row.contact_username,
    botUsername: row.bot_username,
    memoryTopicId: row.memory_topic_id,
    memoryTopicTitle: row.memory_topic_title,
    promptTokens: row.prompt_tokens,
    completionTokens: row.completion_tokens,
    totalTokens: row.total_tokens,
    promptTokensEstimate: toNumber(row.prompt_tokens_estimate),
    completionTokensEstimate: toNumber(row.completion_tokens_estimate),
    totalTokensEstimate: toNumber(row.total_tokens_estimate),
    maxPromptTokens: toNumber(row.max_prompt_tokens),
    maxCompletionTokens: toNumber(row.max_completion_tokens),
    knowledgeSourceCount: toNumber(row.knowledge_source_count),
    metadata: row.metadata || {},
    error: row.error,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

function mapConversation(row) {
  return {
    id: row.id,
    agentId: row.agent_id,
    agentName: row.agent_name,
    integrationId: row.integration_id,
    botUsername: row.bot_username,
    botDisplayName: row.bot_display_name,
    contactId: row.contact_id,
    contactDisplayName: row.contact_display_name,
    contactUsername: row.contact_username,
    contactFirstName: row.contact_first_name,
    contactLastName: row.contact_last_name,
    contactLanguageCode: row.contact_language_code,
    channelType: row.channel_type,
    externalConversationId: row.external_conversation_id,
    conversationType: row.conversation_type,
    title: row.title,
    status: row.status,
    metadata: row.metadata || {},
    inboundCount: toNumber(row.inbound_count),
    outboundCount: toNumber(row.outbound_count),
    messageCount: toNumber(row.message_count),
    lastMessageAt: row.last_message_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    memoryTopics: row.memory_topics || [],
    latestMessages: row.latest_messages || [],
  };
}

async function getWorkflowStats(accountId, workspaceId) {
  const result = await query(
    `
      SELECT
        (
          SELECT COUNT(*)
          FROM agent_channel_conversations
          WHERE account_id = $1 AND workspace_id = $2
        ) AS conversation_count,
        (
          SELECT COUNT(*)
          FROM agent_channel_conversations
          WHERE account_id = $1 AND workspace_id = $2 AND status = 'open'
        ) AS open_conversation_count,
        (
          SELECT COUNT(*)
          FROM agent_channel_messages
          WHERE account_id = $1 AND workspace_id = $2
        ) AS message_count,
        (
          SELECT COUNT(*)
          FROM agent_conversation_memory_topics
          WHERE account_id = $1 AND workspace_id = $2
        ) AS memory_topic_count,
        (
          SELECT COUNT(*)
          FROM ai_runs
          WHERE account_id = $1 AND workspace_id = $2
        ) AS run_count,
        (
          SELECT COALESCE(
            SUM(COALESCE(total_tokens, total_tokens_estimate)),
            0
          )
          FROM ai_runs
          WHERE account_id = $1 AND workspace_id = $2
        ) AS token_count
    `,
    [accountId, workspaceId],
  );
  const row = result.rows[0] || {};

  return {
    conversations: toNumber(row.conversation_count),
    openConversations: toNumber(row.open_conversation_count),
    messages: toNumber(row.message_count),
    memoryTopics: toNumber(row.memory_topic_count),
    aiRuns: toNumber(row.run_count),
    tokens: toNumber(row.token_count),
  };
}

async function listWorkflowConversations(accountId, workspaceId, limit = 30) {
  const result = await query(
    `
      SELECT
        c.id,
        c.agent_id,
        a.name AS agent_name,
        c.integration_id,
        i.bot_username,
        i.bot_display_name,
        c.contact_id,
        contact.display_name AS contact_display_name,
        contact.username AS contact_username,
        contact.first_name AS contact_first_name,
        contact.last_name AS contact_last_name,
        contact.language_code AS contact_language_code,
        c.channel_type,
        c.external_conversation_id,
        c.conversation_type,
        c.title,
        c.status,
        c.metadata,
        c.last_message_at,
        c.created_at,
        c.updated_at,
        COUNT(m.id) FILTER (WHERE m.direction = 'inbound') AS inbound_count,
        COUNT(m.id) FILTER (WHERE m.direction = 'outbound') AS outbound_count,
        COUNT(m.id) AS message_count,
        COALESCE(topic_data.memory_topics, '[]'::jsonb) AS memory_topics,
        COALESCE(message_data.latest_messages, '[]'::jsonb) AS latest_messages
      FROM agent_channel_conversations c
      JOIN agents a
        ON a.id = c.agent_id
       AND a.account_id = c.account_id
       AND a.workspace_id = c.workspace_id
      JOIN agent_channel_integrations i
        ON i.id = c.integration_id
      LEFT JOIN agent_channel_contacts contact
        ON contact.id = c.contact_id
      LEFT JOIN agent_channel_messages m
        ON m.conversation_id = c.id
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', ordered_messages.id,
            'direction', ordered_messages.direction,
            'messageType', ordered_messages.message_type,
            'text', ordered_messages.text,
            'sentAt', ordered_messages.sent_at,
            'createdAt', ordered_messages.created_at
          )
          ORDER BY ordered_messages.message_at ASC
        ) AS latest_messages
        FROM (
          SELECT
            id,
            direction,
            message_type,
            text,
            sent_at,
            created_at,
            COALESCE(sent_at, created_at) AS message_at
          FROM agent_channel_messages
          WHERE conversation_id = c.id
          ORDER BY COALESCE(sent_at, created_at) DESC, created_at DESC
          LIMIT 8
        ) ordered_messages
      ) message_data ON TRUE
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', t.id,
            'title', t.title,
            'status', t.status,
            'summary', t.summary,
            'importantData', t.important_data,
            'tags', t.tags,
            'messageCount', t.message_count,
            'tokenCountEstimate', t.token_count_estimate,
            'lastMessageAt', t.last_message_at,
            'startedAt', t.started_at,
            'endedAt', t.ended_at,
            'updatedAt', t.updated_at
          )
          ORDER BY t.updated_at DESC
        ) AS memory_topics
        FROM agent_conversation_memory_topics t
        WHERE t.conversation_id = c.id
      ) topic_data ON TRUE
      WHERE c.account_id = $1 AND c.workspace_id = $2
      GROUP BY
        c.id,
        a.id,
        i.id,
        contact.id,
        topic_data.memory_topics,
        message_data.latest_messages
      ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.created_at DESC
      LIMIT $3
    `,
    [accountId, workspaceId, limit],
  );

  return result.rows.map(mapConversation);
}

async function listRecentAiRuns(accountId, workspaceId, limit = 50) {
  const result = await query(
    `
      SELECT
        r.*,
        a.name AS agent_name,
        c.title AS conversation_title,
        contact.display_name AS contact_display_name,
        contact.username AS contact_username,
        i.bot_username,
        t.title AS memory_topic_title
      FROM ai_runs r
      LEFT JOIN agents a
        ON a.id = r.agent_id
      LEFT JOIN agent_channel_conversations c
        ON c.id = r.conversation_id
      LEFT JOIN agent_channel_contacts contact
        ON contact.id = c.contact_id
      LEFT JOIN agent_channel_integrations i
        ON i.id = r.integration_id
      LEFT JOIN agent_conversation_memory_topics t
        ON t.id = r.memory_topic_id
      WHERE r.account_id = $1 AND r.workspace_id = $2
      ORDER BY r.created_at DESC
      LIMIT $3
    `,
    [accountId, workspaceId, limit],
  );

  return result.rows.map(mapAiRun);
}

async function getAiRunStats(accountId, workspaceId) {
  const result = await query(
    `
      SELECT
        COUNT(*) FILTER (WHERE status = 'started') AS started_count,
        COUNT(*) FILTER (WHERE status = 'succeeded') AS succeeded_count,
        COUNT(*) FILTER (WHERE status = 'failed') AS failed_count,
        COUNT(*) FILTER (WHERE status = 'skipped') AS skipped_count,
        COALESCE(SUM(COALESCE(total_tokens, total_tokens_estimate)), 0) AS token_count,
        COALESCE(SUM(knowledge_source_count), 0) AS knowledge_source_count
      FROM ai_runs
      WHERE account_id = $1 AND workspace_id = $2
        AND created_at >= NOW() - INTERVAL '24 hours'
    `,
    [accountId, workspaceId],
  );
  const row = result.rows[0] || {};

  return {
    started: toNumber(row.started_count),
    succeeded: toNumber(row.succeeded_count),
    failed: toNumber(row.failed_count),
    skipped: toNumber(row.skipped_count),
    tokens: toNumber(row.token_count),
    knowledgeSources: toNumber(row.knowledge_source_count),
  };
}

async function getWorkflowRunsSnapshot(accountId, workspaceId) {
  const [stats, conversations, recentRuns] = await Promise.all([
    getWorkflowStats(accountId, workspaceId),
    listWorkflowConversations(accountId, workspaceId),
    listRecentAiRuns(accountId, workspaceId),
  ]);

  return {
    stats,
    conversations,
    recentRuns,
  };
}

async function getWorkflowQueuesSnapshot(accountId, workspaceId) {
  const [runStats, recentRuns] = await Promise.all([
    getAiRunStats(accountId, workspaceId),
    listRecentAiRuns(accountId, workspaceId, 30),
  ]);

  return {
    runStats,
    recentRuns,
  };
}

module.exports = {
  getWorkflowQueuesSnapshot,
  getWorkflowRunsSnapshot,
};
