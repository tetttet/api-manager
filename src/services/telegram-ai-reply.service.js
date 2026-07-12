const telegramAiReplyModel = require("../models/telegram-ai-reply.model");
const { env } = require("../config/env");
const { decryptSecret } = require("./channel-encryption.service");
const { generateGroqChatCompletion } = require("./groq-chat.service");
const { sendTelegramMessage } = require("./telegram-api.service");

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i;
const telegramMaxMessageLength = 4096;
const safeTelegramMessageLength = 3900;
const maxKnowledgeContextLength = 6500;
const maxSourceSnippetLength = 1200;
const maxHistoryMessageLength = 2500;

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function getString(value, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

function truncateText(value, maxLength) {
  const text = getString(value);

  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

function unique(values) {
  return [...new Set(values)];
}

function splitConnectedSourceIds(connectionState) {
  const connectedSourceIds = Array.isArray(connectionState?.connectedSourceIds)
    ? connectionState.connectedSourceIds
    : [];
  const generalSourceIds = [];
  const tableIds = [];

  connectedSourceIds.forEach((sourceId) => {
    if (typeof sourceId !== "string") {
      return;
    }

    const [sourceKind, sourceUuid] = sourceId.split(":");

    if (!uuidPattern.test(sourceUuid)) {
      return;
    }

    if (sourceKind === "general") {
      generalSourceIds.push(sourceUuid);
    }

    if (sourceKind === "table") {
      tableIds.push(sourceUuid);
    }
  });

  return {
    generalSourceIds: unique(generalSourceIds),
    tableIds: unique(tableIds),
  };
}

function getColumnLabel(column, index) {
  if (isRecord(column)) {
    return (
      getString(column.label) ||
      getString(column.name) ||
      getString(column.id) ||
      `Column ${index + 1}`
    );
  }

  return getString(column, `Column ${index + 1}`);
}

function formatTableSample(table) {
  const columns = Array.isArray(table.columns) ? table.columns : [];
  const rows = Array.isArray(table.rows) ? table.rows : [];
  const columnLabels = columns.map(getColumnLabel).slice(0, 12);
  const sampleRows = rows.slice(0, 6).map((row) => {
    if (isRecord(row)) {
      return Object.fromEntries(
        Object.entries(row)
          .slice(0, 12)
          .map(([key, value]) => [key, String(value ?? "")]),
      );
    }

    return row;
  });

  return truncateText(
    [
      columnLabels.length > 0 ? `Columns: ${columnLabels.join(", ")}` : "",
      sampleRows.length > 0
        ? `Sample rows: ${JSON.stringify(sampleRows)}`
        : "No sample rows.",
    ]
      .filter(Boolean)
      .join("\n"),
    maxSourceSnippetLength,
  );
}

function formatGeneralKnowledgeSource(source) {
  const title = `${source.name} (${source.knowledgeBaseName})`;

  if (source.type === "text") {
    return `Text source "${title}": ${truncateText(
      source.data.content,
      maxSourceSnippetLength,
    )}`;
  }

  if (source.type === "website") {
    const url = getString(source.data.url);
    const domain = getString(source.data.domain);

    return `Website source "${title}": ${domain || url || "Website source"}`;
  }

  if (source.type === "document") {
    const fileName = getString(source.data.fileName);

    return `Document source "${title}": ${
      fileName || source.cloudinaryUrl || "Uploaded document"
    }`;
  }

  if (source.type === "table" && isRecord(source.data.table)) {
    return `Table source "${title}": ${formatTableSample(source.data.table)}`;
  }

  return `Knowledge source "${title}": ${truncateText(
    JSON.stringify(source.data),
    maxSourceSnippetLength,
  )}`;
}

function formatKnowledgeTable(table) {
  return `Table "${table.name}" (${table.sheetName}): ${formatTableSample(table)}`;
}

function buildKnowledgeContext(generalSources, tables) {
  const entries = [
    ...generalSources.map(formatGeneralKnowledgeSource),
    ...tables.map(formatKnowledgeTable),
  ].filter((entry) => entry.trim());

  if (entries.length === 0) {
    return "";
  }

  return truncateText(entries.join("\n\n"), maxKnowledgeContextLength);
}

function buildSystemPrompt(context, knowledgeContext) {
  const agentName = getString(context.agent.name, "AI assistant");
  const agentDescription = getString(context.agent.description);
  const lines = [
    `You are ${agentName}, an AI assistant replying to Telegram users.`,
  ];

  if (agentDescription) {
    lines.push(`Agent description: ${agentDescription}`);
  }

  lines.push(
    "Answer naturally in the user's language when possible.",
    "Be concise, helpful, and honest. Do not mention internal systems, queues, database tables, Redis, BullMQ, Groq, or Telegram webhook internals.",
    "If the available context is not enough, ask one focused clarifying question.",
  );

  if (context.conversation.title) {
    lines.push(`Telegram chat: ${context.conversation.title}`);
  }

  if (knowledgeContext) {
    lines.push(`Connected knowledge context:\n${knowledgeContext}`);
  }

  return lines.join("\n");
}

function getHistoryContent(message) {
  const text = truncateText(message.text, maxHistoryMessageLength);

  if (text) {
    return text;
  }

  return `[Telegram ${message.messageType || "unknown"} message without text]`;
}

function buildGroqMessages(context, history, knowledgeContext) {
  const messages = [
    {
      role: "system",
      content: buildSystemPrompt(context, knowledgeContext),
    },
  ];

  history.forEach((message) => {
    const role = message.direction === "outbound" ? "assistant" : "user";
    const content = getHistoryContent(message);

    if (content) {
      messages.push({ role, content });
    }
  });

  return messages;
}

function fitTelegramMessageText(text) {
  const trimmedText = getString(text);

  if (trimmedText.length <= telegramMaxMessageLength) {
    return trimmedText;
  }

  return truncateText(trimmedText, safeTelegramMessageLength);
}

async function loadKnowledgeContext(context) {
  const { generalSourceIds, tableIds } = splitConnectedSourceIds(
    context.connectionState,
  );
  const [generalSources, tables] = await Promise.all([
    telegramAiReplyModel.listGeneralKnowledgeSourcesByIds(
      context.integration.accountId,
      context.integration.workspaceId,
      generalSourceIds,
    ),
    telegramAiReplyModel.listKnowledgeTablesByIds(
      context.integration.accountId,
      context.integration.workspaceId,
      tableIds,
    ),
  ]);

  return buildKnowledgeContext(generalSources, tables);
}

async function processTelegramAiReplyJob(jobData, jobMeta = {}) {
  const context = await telegramAiReplyModel.getTelegramAiReplyContext({
    integrationId: jobData.integrationId,
    conversationId: jobData.conversationId,
    inboundMessageId: jobData.inboundMessageId,
  });

  if (!context) {
    return { skipped: true, reason: "missing_context" };
  }

  if (context.agent.status !== "active") {
    return { skipped: true, reason: "agent_inactive" };
  }

  const alreadyReplied =
    await telegramAiReplyModel.hasOutboundReplyForInboundMessage(
      context.conversation.id,
      context.inboundMessage.id,
    );

  if (alreadyReplied) {
    return { skipped: true, reason: "already_replied" };
  }

  const botToken = decryptSecret(context.integration.encryptedToken);
  const [history, knowledgeContext] = await Promise.all([
    telegramAiReplyModel.listConversationMessages(
      context.conversation.id,
      env.ai.maxHistoryMessages,
    ),
    loadKnowledgeContext(context),
  ]);
  const groqReply = await generateGroqChatCompletion(
    buildGroqMessages(context, history, knowledgeContext),
  );
  const replyText = fitTelegramMessageText(groqReply.text);
  const sentMessage = await sendTelegramMessage(botToken, {
    chatId: context.conversation.externalConversationId,
    text: replyText,
  });
  const outboundMessageId =
    await telegramAiReplyModel.insertOutboundTelegramMessage({
      context,
      telegramMessage: sentMessage,
      text: replyText,
      aiMetadata: {
        provider: "groq",
        model: groqReply.model,
        completionId: groqReply.id,
        jobId: jobMeta.id || null,
      },
    });

  return {
    sent: Boolean(outboundMessageId),
    outboundMessageId,
  };
}

module.exports = {
  processTelegramAiReplyJob,
};
