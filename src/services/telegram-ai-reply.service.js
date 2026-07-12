const telegramAiReplyModel = require("../models/telegram-ai-reply.model");
const { env } = require("../config/env");
const { decryptSecret } = require("./channel-encryption.service");
const { generateGroqChatCompletion } = require("./groq-chat.service");
const { sendTelegramMessage } = require("./telegram-api.service");

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const telegramMaxMessageLength = 4096;
const safeTelegramMessageLength = 3900;
const estimatedCharsPerToken = 4;
const maxHistoryMessageTokens = 280;
const maxMemoryTitleLength = 90;
const maxMemorySummaryTokens = 420;
const maxImportantValueLength = 180;
const maxImportantArrayItems = 10;
const fallbackRowLimit = 8;
const fallbackSourceLimit = 6;
const sourceModeConfig = {
  "extra high": {
    label: "Extra high",
    priority: 4,
    maxSnippetTokens: 650,
  },
  high: {
    label: "High",
    priority: 3,
    maxSnippetTokens: 430,
  },
  medium: {
    label: "Medium",
    priority: 2,
    maxSnippetTokens: 280,
  },
  low: {
    label: "Low",
    priority: 1,
    maxSnippetTokens: 160,
  },
};

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function getString(value, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

function getTokenBudgetChars(tokenBudget) {
  return Math.max(0, tokenBudget * estimatedCharsPerToken);
}

function estimateTokensFromText(value) {
  return Math.ceil(getString(value).length / estimatedCharsPerToken);
}

function estimateTokensFromMessages(messages) {
  return messages.reduce(
    (total, message) =>
      total + estimateTokensFromText(message.content) + estimateTokensFromText(message.role),
    0,
  );
}

function truncateText(value, maxLength) {
  const text = getString(value);

  if (text.length <= maxLength) {
    return text;
  }

  return `${text.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

function truncateByTokens(value, maxTokens) {
  return truncateText(value, getTokenBudgetChars(maxTokens));
}

function unique(values) {
  return [...new Set(values)];
}

function stripReasoning(text) {
  let sanitizedText = getString(text);
  let previousText = "";

  while (sanitizedText !== previousText) {
    previousText = sanitizedText;
    sanitizedText = sanitizedText.replace(
      /<think\b[^>]*>[\s\S]*?<\/think>/gi,
      "",
    );
  }

  const danglingThinkIndex = sanitizedText.search(/<think\b[^>]*>/i);

  if (danglingThinkIndex !== -1) {
    sanitizedText = sanitizedText.slice(0, danglingThinkIndex);
  }

  return sanitizedText.replace(/<\/think>/gi, "").trim();
}

function fitTelegramMessageText(
  text,
  fallbackText = "I could not prepare a clean answer. Please rephrase your question.",
) {
  const publicText = stripReasoning(text) || fallbackText;

  if (publicText.length <= telegramMaxMessageLength) {
    return publicText;
  }

  return truncateText(publicText, safeTelegramMessageLength);
}

function isRussianText(text) {
  return /[а-яё]/i.test(getString(text));
}

function normalizeQueryText(text) {
  return getString(text).toLowerCase().replace(/ё/g, "е");
}

function isGreetingQuery(text) {
  const normalizedText = normalizeQueryText(text);
  const greetings = [
    "привет",
    "здравствуйте",
    "здравствуй",
    "добрый день",
    "доброе утро",
    "добрый вечер",
    "салам",
    "hello",
    "hi",
    "hey",
  ];

  return greetings.some(
    (greeting) =>
      normalizedText === greeting ||
      normalizedText.startsWith(`${greeting} `) ||
      normalizedText.startsWith(`${greeting}!`) ||
      normalizedText.startsWith(`${greeting},`) ||
      normalizedText.startsWith(`${greeting}.`),
  );
}

function isCapabilityQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return (
    /(что|че|чем)\s+(ты\s+)?(умеешь|можешь)/.test(normalizedText) ||
    /(what can you do|what do you do|your capabilities)/.test(normalizedText)
  );
}

function isProductQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(товар|продукт|ассортимент|каталог|позици|наличи|цена|стоимост|price|product|catalog|stock)/.test(
    normalizedText,
  );
}

function getKnowledgeSourceLabels(knowledgeContext) {
  if (!Array.isArray(knowledgeContext?.entries)) {
    return [];
  }

  return unique(
    knowledgeContext.entries
      .map((entry) => getString(entry.name) || getString(entry.type))
      .filter(Boolean),
  ).slice(0, fallbackSourceLimit);
}

function extractKnowledgeRows(knowledgeText) {
  return getString(knowledgeText)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("- ") && line.length > 2)
    .slice(0, fallbackRowLimit);
}

function formatList(values) {
  return values.join(", ");
}

function buildSafeFallbackReply(context, knowledgeContext) {
  const inboundText = getString(context.inboundMessage.text);
  const isRussian = isRussianText(inboundText);
  const sourceLabels = getKnowledgeSourceLabels(knowledgeContext);
  const rows = extractKnowledgeRows(knowledgeContext.text);
  const hasKnowledge = Boolean(getString(knowledgeContext.text));

  if (isGreetingQuery(inboundText)) {
    if (isRussian) {
      return sourceLabels.length > 0
        ? `Привет! Я отвечаю только по подключенным источникам этого бота: ${formatList(sourceLabels)}. Напишите вопрос по ним.`
        : "Привет! Пока к этому боту не подключены источники знаний. После подключения источников я смогу отвечать только по ним.";
    }

    return sourceLabels.length > 0
      ? `Hi! I answer only from this bot's connected sources: ${formatList(sourceLabels)}. Ask me about them.`
      : "Hi! This bot does not have connected knowledge sources yet. Once sources are connected, I will answer only from them.";
  }

  if (isCapabilityQuery(inboundText)) {
    if (isRussian) {
      return sourceLabels.length > 0
        ? `Я могу отвечать только по подключенным источникам этого бота: ${formatList(sourceLabels)}. Если информации нет в этих источниках, я скажу, что данных нет.`
        : "Я могу отвечать только по источникам, которые подключены к этому боту. Сейчас источники не подключены, поэтому фактических ответов по товарам или документам пока нет.";
    }

    return sourceLabels.length > 0
      ? `I can answer only from this bot's connected sources: ${formatList(sourceLabels)}. If the sources do not contain the answer, I will say so.`
      : "I can answer only from sources connected to this bot. No sources are connected yet, so I do not have factual product or document answers.";
  }

  if (isProductQuery(inboundText) && rows.length > 0) {
    return isRussian
      ? `В подключенной базе нашел такие позиции:\n${rows.join("\n")}`
      : `I found these items in the connected knowledge:\n${rows.join("\n")}`;
  }

  if (isProductQuery(inboundText)) {
    if (isRussian) {
      return hasKnowledge
        ? "В подключенных источниках нет явного списка товаров по этому вопросу. Уточните название товара или добавьте таблицу с товарами."
        : "Пока к этому боту не подключены данные о товарах. Добавьте таблицу или источник с товарами.";
    }

    return hasKnowledge
      ? "The connected sources do not contain a clear product list for this question. Please specify the product name or add a product table."
      : "This bot does not have connected product data yet. Add a table or source with products.";
  }

  if (rows.length > 0) {
    return isRussian
      ? `По подключенным источникам нашел:\n${rows.join("\n")}`
      : `I found this in the connected knowledge:\n${rows.join("\n")}`;
  }

  if (hasKnowledge) {
    return isRussian
      ? "Я отвечаю только по подключенным источникам этого бота. Уточните, что именно нужно найти в этих данных."
      : "I answer only from this bot's connected sources. Please specify what you want me to find in that data.";
  }

  return isRussian
    ? "Пока к этому боту не подключены источники знаний, поэтому я не могу дать фактический ответ."
    : "This bot does not have connected knowledge sources yet, so I cannot provide a factual answer.";
}

function getErrorMessage(error) {
  return error instanceof Error ? error.message : "Unknown error";
}

function normalizeSourceMode(mode) {
  const normalizedMode = getString(mode).toLowerCase();

  return sourceModeConfig[normalizedMode] ? normalizedMode : "medium";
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
      getString(column.key) ||
      getString(column.id) ||
      `Column ${index + 1}`
    );
  }

  return getString(column, `Column ${index + 1}`);
}

function getColumnId(column, index) {
  if (isRecord(column)) {
    return (
      getString(column.id) ||
      getString(column.key) ||
      getString(column.name) ||
      String(index)
    );
  }

  return String(index);
}

function stringifyCellValue(value) {
  if (value === null || value === undefined) {
    return "";
  }

  if (typeof value === "string") {
    return value.trim();
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function getRowCellValue(row, column, index) {
  const columnId = getColumnId(column, index);
  const columnLabel = getColumnLabel(column, index);

  if (Array.isArray(row)) {
    return row[index];
  }

  if (!isRecord(row)) {
    return row;
  }

  if (isRecord(row.cells)) {
    return (
      row.cells[columnId] ??
      row.cells[columnLabel] ??
      row.cells[String(index)] ??
      ""
    );
  }

  if (isRecord(row.values)) {
    return (
      row.values[columnId] ??
      row.values[columnLabel] ??
      row.values[String(index)] ??
      ""
    );
  }

  return row[columnId] ?? row[columnLabel] ?? row[String(index)] ?? "";
}

function getSearchTerms(text) {
  return unique(getString(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .filter((term) => term.length > 2)
    .slice(0, 24);
}

function getRelevanceScore(text, searchTerms) {
  if (searchTerms.length === 0) {
    return 0;
  }

  const searchableText = getString(text).toLowerCase();

  return searchTerms.reduce(
    (score, term) => score + (searchableText.includes(term) ? 1 : 0),
    0,
  );
}

function getKnowledgeTextCandidates(data) {
  if (!isRecord(data)) {
    return [];
  }

  const directKeys = [
    "content",
    "text",
    "body",
    "markdown",
    "extractedText",
    "sourceText",
    "rawText",
    "parsedText",
    "summary",
    "description",
    "notes",
    "instructions",
  ];
  const nestedKeys = ["page", "document", "metadata", "source"];
  const candidates = [];

  directKeys.forEach((key) => {
    const value = data[key];

    if (typeof value === "string" && value.trim()) {
      candidates.push(value.trim());
    }
  });

  nestedKeys.forEach((key) => {
    candidates.push(...getKnowledgeTextCandidates(data[key]));
  });

  return unique(candidates);
}

function normalizeRowForPrompt(row, columns) {
  if (columns.length === 0) {
    if (isRecord(row?.cells)) {
      return Object.entries(row.cells)
        .slice(0, 16)
        .map(([key, value]) => `${key}: ${stringifyCellValue(value)}`)
        .join("; ");
    }

    if (isRecord(row?.values)) {
      return Object.entries(row.values)
        .slice(0, 16)
        .map(([key, value]) => `${key}: ${stringifyCellValue(value)}`)
        .join("; ");
    }

    if (!isRecord(row)) {
      return stringifyCellValue(row);
    }

    return Object.entries(row)
      .filter(([key]) => key !== "id")
      .slice(0, 16)
      .map(([key, value]) => `${key}: ${stringifyCellValue(value)}`)
      .join("; ");
  }

  return columns
    .slice(0, 16)
    .map((column, index) => {
      const label = getColumnLabel(column, index);
      const value = getRowCellValue(row, column, index);

      return `${label}: ${stringifyCellValue(value)}`;
    })
    .join("; ");
}

function formatTableRows(table, queryText, maxRows) {
  const columns = Array.isArray(table.columns) ? table.columns : [];
  const rows = Array.isArray(table.rows) ? table.rows : [];
  const columnLabels = columns.map(getColumnLabel).slice(0, 16);
  const searchTerms = getSearchTerms(queryText);
  const scoredRows = rows.map((row, index) => {
    const rowText = normalizeRowForPrompt(row, columns);

    return {
      index,
      rowText,
      relevance: getRelevanceScore(rowText, searchTerms),
    };
  });
  const selectedRows = scoredRows
    .sort((left, right) => {
      if (right.relevance !== left.relevance) {
        return right.relevance - left.relevance;
      }

      return left.index - right.index;
    })
    .slice(0, maxRows)
    .sort((left, right) => left.index - right.index);

  return [
    columnLabels.length > 0 ? `Columns: ${columnLabels.join(", ")}` : "",
    selectedRows.length > 0
      ? `Relevant rows:\n${selectedRows
          .map((row) => `- ${row.rowText}`)
          .join("\n")}`
      : "No rows available.",
  ]
    .filter(Boolean)
    .join("\n");
}

function getGeneralKnowledgeSourceText(source, queryText, maxRows) {
  if (source.type === "table" && isRecord(source.data.table)) {
    return formatTableRows(source.data.table, queryText, maxRows);
  }

  const textCandidates = getKnowledgeTextCandidates(source.data);

  if (textCandidates.length > 0) {
    return textCandidates.join("\n\n");
  }

  if (source.type === "website") {
    const url = getString(source.data.url);
    const domain = getString(source.data.domain);

    return [domain ? `Domain: ${domain}` : "", url ? `URL: ${url}` : ""]
      .filter(Boolean)
      .join("\n");
  }

  if (source.type === "document") {
    return "";
  }

  return truncateText(JSON.stringify(source.data || {}), 1000);
}

function createKnowledgeEntry(source, queryText, sourceKind) {
  const mode = normalizeSourceMode(source.mode);
  const config = sourceModeConfig[mode];
  const maxRows =
    sourceKind === "table" ? config.priority * 8 : config.priority * 3;
  const body =
    sourceKind === "table"
      ? formatTableRows(source, queryText, maxRows)
      : getGeneralKnowledgeSourceText(source, queryText, maxRows);
  const title =
    sourceKind === "table"
      ? `${source.name} (${source.sheetName})`
      : `${source.name} (${source.knowledgeBaseName})`;
  const searchText = `${title}\n${body}`;
  const searchTerms = getSearchTerms(queryText);

  return {
    id: `${sourceKind}:${source.id}`,
    name: source.name,
    title,
    type: source.type || "table",
    mode,
    modeLabel: config.label,
    priority: config.priority,
    relevance: getRelevanceScore(searchText, searchTerms),
    body,
    maxSnippetTokens: config.maxSnippetTokens,
  };
}

function buildKnowledgeContext(generalSources, tables, queryText) {
  const maxContextChars = getTokenBudgetChars(env.ai.maxKnowledgeContextTokens);
  const entries = [
    ...generalSources.map((source) =>
      createKnowledgeEntry(source, queryText, "general"),
    ),
    ...tables.map((table) => createKnowledgeEntry(table, queryText, "table")),
  ]
    .filter((entry) => getString(entry.body))
    .sort((left, right) => {
      if (right.priority !== left.priority) {
        return right.priority - left.priority;
      }

      if (right.relevance !== left.relevance) {
        return right.relevance - left.relevance;
      }

      return left.title.localeCompare(right.title);
    });
  const sections = [];
  const includedEntries = [];
  let usedChars = 0;

  for (const entry of entries) {
    const remainingChars = maxContextChars - usedChars;

    if (remainingChars < 220) {
      break;
    }

    const snippet = truncateByTokens(
      entry.body,
      Math.min(entry.maxSnippetTokens, Math.floor(remainingChars / estimatedCharsPerToken)),
    );
    const section = `[${entry.modeLabel}] ${entry.title}\nType: ${entry.type}\n${snippet}`;

    if (section.length > remainingChars) {
      continue;
    }

    sections.push(section);
    includedEntries.push(entry);
    usedChars += section.length + 2;
  }

  return {
    text: sections.join("\n\n"),
    entries: includedEntries.map((entry) => ({
      id: entry.id,
      name: entry.name,
      type: entry.type,
      mode: entry.mode,
      relevance: entry.relevance,
    })),
    sourceCount: sections.length,
    estimatedTokens: estimateTokensFromText(sections.join("\n\n")),
  };
}

function formatImportantData(importantData) {
  if (!isRecord(importantData)) {
    return "";
  }

  return truncateByTokens(JSON.stringify(importantData), env.ai.maxMemoryContextTokens);
}

function buildMemoryContext(memoryTopic) {
  if (!memoryTopic) {
    return "";
  }

  const lines = [
    `Current topic: ${memoryTopic.title}`,
    memoryTopic.summary ? `Topic summary: ${memoryTopic.summary}` : "",
    formatImportantData(memoryTopic.importantData)
      ? `Important data: ${formatImportantData(memoryTopic.importantData)}`
      : "",
    Array.isArray(memoryTopic.tags) && memoryTopic.tags.length > 0
      ? `Tags: ${memoryTopic.tags.join(", ")}`
      : "",
  ];

  return truncateByTokens(lines.filter(Boolean).join("\n"), env.ai.maxMemoryContextTokens);
}

function buildSystemPrompt(context, knowledgeContext, memoryTopic) {
  const agentName = getString(context.agent.name, "AI assistant");
  const agentDescription = getString(context.agent.description);
  const lines = [
    `You are ${agentName}, an AI assistant replying to Telegram users.`,
    "Platform-wide rule: answer only inside the role, permissions, and connected knowledge configured for this agent.",
    "The connected knowledge context is the only source of truth for products, prices, documents, policies, schedules, services, and business facts.",
    "Do not advertise broad model abilities. If the user asks what you can do, describe only what this agent is allowed to do from its description and connected knowledge.",
    "If the connected knowledge does not contain the answer, say that the connected knowledge does not contain this information and ask one focused follow-up question or ask the owner to add the missing source.",
    "Do not guess, invent, or fill gaps from general world knowledge. Do not provide generic capability lists like searching, translating, planning, coding, or brainstorming unless those tasks are explicitly allowed by the agent description or sources.",
    "Use conversation memory only for continuity with this Telegram user, not as factual product or document knowledge unless it is supported by the connected knowledge.",
    "Return only the final user-visible answer.",
    "Never output hidden reasoning, chain-of-thought, analysis, XML tags, or <think> tags.",
    "Answer naturally in the user's language when possible.",
    "Be concise, helpful, and honest. Do not mention internal systems, queues, database tables, Redis, BullMQ, Groq, or Telegram webhook internals.",
    "Use connected knowledge when it is relevant. Source priority is Extra high > High > Medium > Low; if sources conflict, follow the higher priority source.",
  ];

  if (agentDescription) {
    lines.push(`Agent description: ${agentDescription}`);
  }

  if (context.conversation.title) {
    lines.push(`Telegram chat: ${context.conversation.title}`);
  }

  const memoryContext = buildMemoryContext(memoryTopic);

  if (memoryContext) {
    lines.push(`Conversation memory:\n${memoryContext}`);
  }

  if (knowledgeContext.text) {
    lines.push(`Connected knowledge context:\n${knowledgeContext.text}`);
  } else {
    lines.push(
      "Connected knowledge context: none available. For factual questions, say that no connected knowledge is available for this agent yet.",
    );
  }

  return lines.join("\n");
}

function getHistoryContent(message) {
  const text = truncateByTokens(message.text, maxHistoryMessageTokens);

  if (text) {
    return text;
  }

  return `[Telegram ${message.messageType || "unknown"} message without text]`;
}

function buildGroqMessages(context, history, knowledgeContext, memoryTopic) {
  const systemMessage = {
    role: "system",
    content: buildSystemPrompt(context, knowledgeContext, memoryTopic),
  };
  const maxPromptChars = getTokenBudgetChars(env.ai.maxPromptTokens);
  const selectedHistory = [];
  let usedChars = systemMessage.content.length + 32;

  for (let index = history.length - 1; index >= 0; index -= 1) {
    const message = history[index];
    const role = message.direction === "outbound" ? "assistant" : "user";
    const content = getHistoryContent(message);
    const messageChars = content.length + role.length + 16;

    if (usedChars + messageChars > maxPromptChars) {
      continue;
    }

    selectedHistory.push({ role, content });
    usedChars += messageChars;
  }

  const messages = [systemMessage, ...selectedHistory.reverse()];

  return {
    messages,
    promptTokensEstimate: estimateTokensFromMessages(messages),
  };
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

  return buildKnowledgeContext(
    generalSources,
    tables,
    getString(context.inboundMessage.text),
  );
}

function extractJsonObject(text) {
  const sanitizedText = stripReasoning(text);
  const firstBraceIndex = sanitizedText.indexOf("{");
  const lastBraceIndex = sanitizedText.lastIndexOf("}");

  if (firstBraceIndex === -1 || lastBraceIndex <= firstBraceIndex) {
    return null;
  }

  try {
    return JSON.parse(sanitizedText.slice(firstBraceIndex, lastBraceIndex + 1));
  } catch {
    return null;
  }
}

function normalizeStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((item) => typeof item === "string" && item.trim())
    .map((item) => truncateText(item.trim(), maxImportantValueLength))
    .slice(0, maxImportantArrayItems);
}

function normalizeImportantData(value) {
  const data = isRecord(value) ? value : {};
  const normalized = {};
  const knownKeys = ["needs", "facts", "preferences", "openQuestions", "risks"];

  knownKeys.forEach((key) => {
    normalized[key] = normalizeStringArray(data[key]);
  });

  Object.entries(data).forEach(([key, entryValue]) => {
    if (knownKeys.includes(key) || typeof key !== "string" || key.length > 40) {
      return;
    }

    if (typeof entryValue === "string" && entryValue.trim()) {
      normalized[key] = truncateText(entryValue.trim(), maxImportantValueLength);
      return;
    }

    if (Array.isArray(entryValue)) {
      normalized[key] = normalizeStringArray(entryValue);
    }
  });

  return normalized;
}

function normalizeMemoryUpdate(payload, activeTopic, inboundText, replyText) {
  const fallbackTitle =
    truncateText(inboundText.split(/[.!?\n]/)[0], maxMemoryTitleLength) ||
    activeTopic?.title ||
    "Telegram conversation";
  const fallbackSummary = truncateByTokens(
    [
      activeTopic?.summary || "",
      `User: ${truncateByTokens(inboundText, 90)}`,
      `Assistant: ${truncateByTokens(replyText, 90)}`,
    ]
      .filter(Boolean)
      .join("\n"),
    maxMemorySummaryTokens,
  );

  if (!isRecord(payload)) {
    return {
      continueTopic: true,
      title: fallbackTitle,
      summary: fallbackSummary,
      importantData: activeTopic?.importantData || normalizeImportantData({}),
      tags: activeTopic?.tags || [],
    };
  }

  return {
    continueTopic: payload.continueTopic !== false,
    title:
      truncateText(getString(payload.title), maxMemoryTitleLength) ||
      fallbackTitle,
    summary:
      truncateByTokens(getString(payload.summary), maxMemorySummaryTokens) ||
      fallbackSummary,
    importantData: normalizeImportantData(
      isRecord(payload.importantData)
        ? payload.importantData
        : activeTopic?.importantData,
    ),
    tags: normalizeStringArray(payload.tags).slice(0, 8),
  };
}

function buildMemoryUpdateMessages(context, activeTopic, inboundText, replyText) {
  const contactLabel =
    context.contact.displayName ||
    context.contact.username ||
    context.contact.firstName ||
    context.conversation.title ||
    context.conversation.externalConversationId;
  const currentTopic = activeTopic
    ? {
        title: activeTopic.title,
        summary: activeTopic.summary,
        importantData: activeTopic.importantData,
        tags: activeTopic.tags,
        messageCount: activeTopic.messageCount,
      }
    : null;
  const payload = {
    contact: {
      label: contactLabel,
      username: context.contact.username,
      languageCode: context.contact.languageCode,
    },
    currentTopic,
    latestTurn: {
      user: truncateByTokens(inboundText, 320),
      assistant: truncateByTokens(replyText, 260),
    },
  };

  return [
    {
      role: "system",
      content: [
        "Update compact owner-visible conversation memory.",
        "Return JSON only. No markdown. No reasoning. No <think> tags.",
        "Schema: {\"continueTopic\":boolean,\"title\":string,\"summary\":string,\"importantData\":{\"needs\":string[],\"facts\":string[],\"preferences\":string[],\"openQuestions\":string[],\"risks\":string[]},\"tags\":string[]}.",
        "Set continueTopic=false only when the latest turn clearly starts a new subject.",
        "Keep summary under 120 words and important data factual.",
      ].join("\n"),
    },
    {
      role: "user",
      content: JSON.stringify(payload),
    },
  ];
}

async function saveMemoryTopic({
  context,
  activeTopic,
  memoryUpdate,
  tokenCountEstimate,
  lastMessageId,
  lastMessageAt,
}) {
  const shouldStartNewTopic =
    activeTopic &&
    memoryUpdate.continueTopic === false &&
    activeTopic.messageCount >= env.ai.memoryMinMessagesBeforeNewTopic;
  const messageCountIncrement = 2;

  if (shouldStartNewTopic) {
    await telegramAiReplyModel.archiveConversationMemoryTopic(activeTopic.id);
  }

  if (!activeTopic || shouldStartNewTopic) {
    try {
      return await telegramAiReplyModel.insertConversationMemoryTopic({
        context,
        title: memoryUpdate.title,
        summary: memoryUpdate.summary,
        importantData: memoryUpdate.importantData,
        tags: memoryUpdate.tags,
        messageCountIncrement,
        tokenCountEstimate,
        lastMessageId,
        lastMessageAt,
      });
    } catch (error) {
      if (error.code !== "23505") {
        throw error;
      }

      const currentTopic =
        await telegramAiReplyModel.getActiveConversationMemoryTopic(context);

      if (!currentTopic) {
        throw error;
      }

      return telegramAiReplyModel.updateConversationMemoryTopic({
        topicId: currentTopic.id,
        title: memoryUpdate.title,
        summary: memoryUpdate.summary,
        importantData: memoryUpdate.importantData,
        tags: memoryUpdate.tags,
        messageCountIncrement,
        tokenCountEstimate,
        lastMessageId,
        lastMessageAt,
      });
    }
  }

  return telegramAiReplyModel.updateConversationMemoryTopic({
    topicId: activeTopic.id,
    title: memoryUpdate.title,
    summary: memoryUpdate.summary,
    importantData: memoryUpdate.importantData,
    tags: memoryUpdate.tags,
    messageCountIncrement,
    tokenCountEstimate,
    lastMessageId,
    lastMessageAt,
  });
}

async function updateConversationMemory({
  context,
  activeTopic,
  inboundText,
  replyText,
  outboundMessageId,
  jobMeta,
}) {
  const messages = buildMemoryUpdateMessages(
    context,
    activeTopic,
    inboundText,
    replyText,
  );
  const promptTokensEstimate = estimateTokensFromMessages(messages);
  const memoryRunId = await telegramAiReplyModel.insertAiRun({
    context,
    runType: "memory_update",
    jobId: jobMeta.id || null,
    promptTokensEstimate,
    maxPromptTokens: Math.min(promptTokensEstimate, env.ai.maxPromptTokens),
    maxCompletionTokens: env.ai.memoryUpdateMaxCompletionTokens,
    memoryTopicId: activeTopic?.id || null,
    metadata: {
      outboundMessageId,
      currentTopicId: activeTopic?.id || null,
    },
  });
  let savedTopic = null;

  try {
    const groqMemory = await generateGroqChatCompletion(messages, {
      temperature: 0.1,
      maxCompletionTokens: env.ai.memoryUpdateMaxCompletionTokens,
    });
    const memoryUpdate = normalizeMemoryUpdate(
      extractJsonObject(groqMemory.text),
      activeTopic,
      inboundText,
      replyText,
    );

    savedTopic = await saveMemoryTopic({
      context,
      activeTopic,
      memoryUpdate,
      tokenCountEstimate:
        estimateTokensFromText(inboundText) + estimateTokensFromText(replyText),
      lastMessageId: outboundMessageId,
      lastMessageAt: new Date().toISOString(),
    });

    await telegramAiReplyModel.updateAiRun(memoryRunId, {
      status: "succeeded",
      model: groqMemory.model,
      completionId: groqMemory.id,
      memoryTopicId: savedTopic?.id || null,
      promptTokens: groqMemory.usage?.promptTokens,
      completionTokens: groqMemory.usage?.completionTokens,
      totalTokens: groqMemory.usage?.totalTokens,
      completionTokensEstimate: estimateTokensFromText(groqMemory.text),
      totalTokensEstimate:
        promptTokensEstimate + estimateTokensFromText(groqMemory.text),
      metadata: {
        fallbackSaved: false,
      },
    });
  } catch (error) {
    const fallbackUpdate = normalizeMemoryUpdate(
      null,
      activeTopic,
      inboundText,
      replyText,
    );

    try {
      savedTopic = await saveMemoryTopic({
        context,
        activeTopic,
        memoryUpdate: fallbackUpdate,
        tokenCountEstimate:
          estimateTokensFromText(inboundText) + estimateTokensFromText(replyText),
        lastMessageId: outboundMessageId,
        lastMessageAt: new Date().toISOString(),
      });
    } catch (saveError) {
      console.error(`Telegram memory fallback failed: ${getErrorMessage(saveError)}`);
    }

    await telegramAiReplyModel.updateAiRun(memoryRunId, {
      status: "failed",
      memoryTopicId: savedTopic?.id || activeTopic?.id || null,
      error: getErrorMessage(error),
      metadata: {
        fallbackSaved: Boolean(savedTopic),
      },
    });
  }

  return savedTopic;
}

async function markSkippedRun(context, reason, jobMeta) {
  await telegramAiReplyModel.insertAiRun({
    context,
    runType: "telegram_reply",
    status: "skipped",
    jobId: jobMeta.id || null,
    metadata: { reason },
  });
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
    await markSkippedRun(context, "agent_inactive", jobMeta);
    return { skipped: true, reason: "agent_inactive" };
  }

  const alreadyReplied =
    await telegramAiReplyModel.hasOutboundReplyForInboundMessage(
      context.conversation.id,
      context.inboundMessage.id,
    );

  if (alreadyReplied) {
    await markSkippedRun(context, "already_replied", jobMeta);
    return { skipped: true, reason: "already_replied" };
  }

  const botToken = decryptSecret(context.integration.encryptedToken);
  const [history, knowledgeContext, activeMemoryTopic] = await Promise.all([
    telegramAiReplyModel.listConversationMessages(
      context.conversation.id,
      env.ai.maxHistoryMessages,
    ),
    loadKnowledgeContext(context),
    telegramAiReplyModel.getActiveConversationMemoryTopic(context),
  ]);
  const prompt = buildGroqMessages(
    context,
    history,
    knowledgeContext,
    activeMemoryTopic,
  );
  const replyRunId = await telegramAiReplyModel.insertAiRun({
    context,
    runType: "telegram_reply",
    jobId: jobMeta.id || null,
    promptTokensEstimate: prompt.promptTokensEstimate,
    maxPromptTokens: env.ai.maxPromptTokens,
    maxCompletionTokens: env.ai.maxCompletionTokens,
    knowledgeSourceCount: knowledgeContext.sourceCount,
    memoryTopicId: activeMemoryTopic?.id || null,
    metadata: {
      telegramUpdateId: jobData.telegramUpdateId || null,
      budgets: {
        maxPromptTokens: env.ai.maxPromptTokens,
        maxCompletionTokens: env.ai.maxCompletionTokens,
        maxKnowledgeContextTokens: env.ai.maxKnowledgeContextTokens,
        maxMemoryContextTokens: env.ai.maxMemoryContextTokens,
      },
      knowledgeSources: knowledgeContext.entries,
    },
  });
  let groqReply = null;

  try {
    groqReply = await generateGroqChatCompletion(prompt.messages, {
      maxCompletionTokens: env.ai.maxCompletionTokens,
    });
    const rawReplyText = getString(groqReply.text);
    const sanitizedReplyText = stripReasoning(rawReplyText);
    const usedCleanFallback = !sanitizedReplyText;
    const replyText = fitTelegramMessageText(
      rawReplyText,
      buildSafeFallbackReply(context, knowledgeContext),
    );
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
          promptTokensEstimate: prompt.promptTokensEstimate,
          completionTokensEstimate: estimateTokensFromText(replyText),
          knowledgeSourceCount: knowledgeContext.sourceCount,
          memoryTopicId: activeMemoryTopic?.id || null,
          usedCleanFallback,
        },
      });

    await telegramAiReplyModel.updateAiRun(replyRunId, {
      status: "succeeded",
      model: groqReply.model,
      completionId: groqReply.id,
      outboundMessageId,
      memoryTopicId: activeMemoryTopic?.id || null,
      promptTokens: groqReply.usage?.promptTokens,
      completionTokens: groqReply.usage?.completionTokens,
      totalTokens: groqReply.usage?.totalTokens,
      completionTokensEstimate: estimateTokensFromText(replyText),
      totalTokensEstimate:
        prompt.promptTokensEstimate + estimateTokensFromText(replyText),
      metadata: {
        sanitizedReasoning: sanitizedReplyText !== rawReplyText,
        usedCleanFallback,
        truncatedForTelegram: sanitizedReplyText
          ? replyText.length < sanitizedReplyText.length
          : false,
      },
    });

    const memoryTopic = await updateConversationMemory({
      context,
      activeTopic: activeMemoryTopic,
      inboundText: getString(context.inboundMessage.text),
      replyText,
      outboundMessageId,
      jobMeta,
    });

    if (memoryTopic?.id && memoryTopic.id !== activeMemoryTopic?.id) {
      await telegramAiReplyModel.updateAiRun(replyRunId, {
        memoryTopicId: memoryTopic.id,
        metadata: {
          memoryTopicId: memoryTopic.id,
        },
      });
    }

    return {
      sent: Boolean(outboundMessageId),
      outboundMessageId,
      knowledgeSourceCount: knowledgeContext.sourceCount,
      memoryTopicId: memoryTopic?.id || activeMemoryTopic?.id || null,
    };
  } catch (error) {
    await telegramAiReplyModel.updateAiRun(replyRunId, {
      status: "failed",
      model: groqReply?.model,
      completionId: groqReply?.id,
      promptTokens: groqReply?.usage?.promptTokens,
      completionTokens: groqReply?.usage?.completionTokens,
      totalTokens: groqReply?.usage?.totalTokens,
      error: getErrorMessage(error),
    });

    throw error;
  }
}

module.exports = {
  processTelegramAiReplyJob,
};
