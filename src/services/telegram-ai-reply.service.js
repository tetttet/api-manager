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
const fallbackSourceLimit = 6;
const directProductListLimit = 5;
const directProductMatchLimit = 4;
const directProductAlternativeLimit = 4;
const directProductMinScore = 4;
const directProductMinMatchRatio = 0.6;
const searchStopWords = new Set([
  "а",
  "без",
  "бы",
  "в",
  "вам",
  "вас",
  "ваш",
  "ваша",
  "ваше",
  "ваши",
  "во",
  "вещи",
  "вещь",
  "где",
  "да",
  "дай",
  "для",
  "до",
  "его",
  "ее",
  "есть",
  "если",
  "из",
  "или",
  "как",
  "какая",
  "какие",
  "какой",
  "какую",
  "каталог",
  "ли",
  "лучше",
  "лучший",
  "мне",
  "могу",
  "можете",
  "можешь",
  "можно",
  "мой",
  "моя",
  "мы",
  "на",
  "найди",
  "нам",
  "нас",
  "не",
  "нет",
  "но",
  "нужен",
  "нужна",
  "нужно",
  "о",
  "об",
  "от",
  "по",
  "покажи",
  "позиции",
  "посоветовать",
  "посоветуешь",
  "посоветуй",
  "подробнее",
  "продукт",
  "продукты",
  "покупать",
  "купить",
  "детали",
  "детально",
  "детальнее",
  "инфо",
  "информация",
  "характеристики",
  "полностью",
  "с",
  "сколько",
  "стоит",
  "такие",
  "товар",
  "товара",
  "товаров",
  "товары",
  "ты",
  "тебя",
  "у",
  "что",
  "это",
  "еще",
  "я",
  "a",
  "about",
  "an",
  "and",
  "any",
  "are",
  "catalog",
  "do",
  "find",
  "for",
  "have",
  "how",
  "in",
  "is",
  "it",
  "list",
  "me",
  "of",
  "on",
  "price",
  "product",
  "products",
  "show",
  "stock",
  "the",
  "there",
  "to",
  "what",
  "with",
  "you",
  "buy",
  "recommend",
  "suggest",
]);
const categoryHints = [
  {
    category: "спорт",
    terms: [
      "спорт",
      "фитнес",
      "гантел",
      "тренаж",
      "пресс",
      "ролик",
      "коврик",
      "мяч",
      "sport",
      "fitness",
    ],
  },
  {
    category: "дом",
    terms: [
      "дом",
      "кухн",
      "кружк",
      "термокруж",
      "посуда",
      "house",
      "home",
      "kitchen",
      "mug",
    ],
  },
  {
    category: "канцеляр",
    terms: [
      "канцел",
      "стикер",
      "ручк",
      "блокнот",
      "бумаг",
      "office",
      "stationery",
      "sticker",
    ],
  },
];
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
  return getString(text)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ё/g, "е");
}

function tokenizeSearchText(text) {
  return normalizeQueryText(text).match(/[\p{L}\p{N}]+/gu) || [];
}

function getTermRoot(term) {
  const normalizedTerm = normalizeQueryText(term);

  if (normalizedTerm.length < 5) {
    return normalizedTerm;
  }

  return normalizedTerm.replace(
    /(иями|ями|ами|ого|ему|ому|ыми|ими|ая|яя|ое|ее|ые|ие|ый|ий|ой|ам|ям|ах|ях|ов|ев|ом|ем|а|я|ы|и|у|ю|е|о)$/u,
    "",
  );
}

function getTermVariants(term) {
  return unique([normalizeQueryText(term), getTermRoot(term)]).filter(
    (variant) => variant.length > 1,
  );
}

function normalizedTextIncludesTerm(text, term) {
  const normalizedText = normalizeQueryText(text);

  return getTermVariants(term).some((variant) =>
    normalizedText.includes(variant),
  );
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

function isRecommendationQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(посовет|порекоменду|подбери|подобрать|выбрать|лучше купить|что взять|какой .*лучше|какую .*лучше|какие .*лучше|recommend|suggest|which .*buy|what should i buy)/.test(
    normalizedText,
  );
}

function isProductQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(товар|продукт|ассортимент|каталог|позици|наличи|цена|стоимост|артикул|бренд|остат|склад|статус|подробнее|детал|price|product|catalog|stock|sku|brand|status|details)/.test(
    normalizedText,
  );
}

function isAvailabilityQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(у тебя есть|есть ли|есть\??|в наличии|наличи|остат|найди|покажи|ищу|подбери|available|in stock|do you have|have any|find|show)/.test(
    normalizedText,
  );
}

function isProductListQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(какие\s+(товар|продукт|позици)|что\s+(есть|в наличии)|ассортимент|каталог|список\s+(товар|продукт|позици)|list\s+(products|items)|catalog)/.test(
    normalizedText,
  );
}

function isPriceQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(цена|стоимост|сколько стоит|price|cost)/.test(normalizedText);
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

function formatNaturalList(values, fallback = "", conjunction = "и") {
  const cleanedValues = unique(
    values.map((value) => getString(value)).filter(Boolean),
  );

  if (cleanedValues.length === 0) {
    return fallback;
  }

  if (cleanedValues.length === 1) {
    return cleanedValues[0];
  }

  if (cleanedValues.length === 2) {
    return `${cleanedValues[0]} ${conjunction} ${cleanedValues[1]}`;
  }

  return `${cleanedValues.slice(0, -1).join(", ")} ${conjunction} ${
    cleanedValues[cleanedValues.length - 1]
  }`;
}

function buildSafeFallbackReply(context, knowledgeContext) {
  const inboundText = getString(context.inboundMessage.text);
  const isRussian = isRussianText(inboundText);
  const hasKnowledge = Boolean(getString(knowledgeContext.text));
  const rows = getSearchableRows(knowledgeContext);
  const directReply = buildDirectTelegramReply(context, knowledgeContext);

  if (directReply?.text) {
    return directReply.text;
  }

  if (isGreetingQuery(inboundText)) {
    if (isRussian) {
      return hasKnowledge
        ? "Привет! Помогу найти товар, проверить цену или подобрать вариант под задачу. Что ищете?"
        : "Привет! Пока у меня нет базы для точных ответов, но когда она появится, я смогу помогать с товарами и вопросами.";
    }

    return hasKnowledge
      ? "Hi! I can help find products, check prices, or pick a good option. What are you looking for?"
      : "Hi! I do not have a knowledge base for exact answers yet, but once it is connected I can help with products and questions.";
  }

  if (isCapabilityQuery(inboundText)) {
    if (isRussian) {
      return hasKnowledge
        ? buildDirectCapabilityReply(context, knowledgeContext)
        : "Пока у меня нет базы. Когда появятся товары или тексты, смогу быстро искать, сравнивать и отвечать по ним.";
    }

    return hasKnowledge
      ? buildDirectCapabilityReply(context, knowledgeContext)
      : "No knowledge base is connected yet. Once products or texts are added, I can search, compare, and answer from them.";
  }

  if (isProductQuery(inboundText) && rows.length > 0) {
    return isRussian
      ? `Нашел несколько вариантов:\n${formatProductBullets(
          rows.slice(0, directProductListLimit),
          getProductFormatOptions(inboundText),
        )}`
      : `I found a few options:\n${formatProductBullets(
          rows.slice(0, directProductListLimit),
          getProductFormatOptions(inboundText),
        )}`;
  }

  if (isProductQuery(inboundText)) {
    if (isRussian) {
      return hasKnowledge
        ? "Пока не понял, какой товар нужен. Напишите название, бренд, артикул или категорию."
        : "Пока у меня нет товарной базы для точного ответа.";
    }

    return hasKnowledge
      ? "I am not sure which product you mean. Send a name, brand, SKU, or category."
      : "I do not have a product base for an exact answer yet.";
  }

  if (hasKnowledge) {
    return isRussian
      ? "Уточните, пожалуйста, что нужно: найти товар, проверить цену, наличие или помочь выбрать?"
      : "Please clarify what you need: find a product, check a price, stock, or pick an option?";
  }

  return isRussian
    ? "Пока у меня нет базы для точного ответа."
    : "I do not have a knowledge base for an exact answer yet.";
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

function getSearchTerms(text, excludedLabels = []) {
  const excludedTerms = new Set(
    excludedLabels.flatMap((label) => tokenizeSearchText(label)),
  );

  return unique(tokenizeSearchText(text))
    .filter((term) => term.length > 2)
    .filter((term) => !searchStopWords.has(term))
    .filter((term) => !excludedTerms.has(term))
    .slice(0, 24);
}

function getRelevanceScore(text, searchTerms) {
  if (searchTerms.length === 0) {
    return 0;
  }

  const searchableText = normalizeQueryText(text);

  return searchTerms.reduce(
    (score, term) =>
      score +
      (getTermVariants(term).some((variant) => searchableText.includes(variant))
        ? 1
        : 0),
    0,
  );
}

function getColumnRole(label) {
  const normalizedLabel = normalizeQueryText(label);

  if (/(sku|артикул|код)/.test(normalizedLabel)) {
    return "sku";
  }

  if (/(^id$|id товара|product id|product_id)/.test(normalizedLabel)) {
    return "id";
  }

  if (/(бренд|brand|maker|manufacturer)/.test(normalizedLabel)) {
    return "brand";
  }

  if (/(категор|category|раздел|group)/.test(normalizedLabel)) {
    return "category";
  }

  if (/(цена продаж|цена|стоимост|price|sale price)/.test(normalizedLabel)) {
    return "price";
  }

  if (/(остат|налич|stock|quantity|qty|количество|кол-во)/.test(normalizedLabel)) {
    return "stock";
  }

  if (/(статус|status)/.test(normalizedLabel)) {
    return "status";
  }

  if (/(рейтинг|rating)/.test(normalizedLabel)) {
    return "rating";
  }

  if (/(марж|margin)/.test(normalizedLabel)) {
    return "margin";
  }

  if (/(поставщик|supplier|vendor)/.test(normalizedLabel)) {
    return "supplier";
  }

  if (/(себестоим|cost)/.test(normalizedLabel)) {
    return "cost";
  }

  if (/(назван|наимен|товар|продукт|product|item|name|title)/.test(normalizedLabel)) {
    return "name";
  }

  return "detail";
}

function getRowFields(row, columns) {
  if (columns.length > 0) {
    return columns
      .map((column, index) => {
        const label = getColumnLabel(column, index);
        const value = stringifyCellValue(getRowCellValue(row, column, index));

        return {
          label,
          role: getColumnRole(label),
          value,
        };
      })
      .filter((field) => field.value);
  }

  if (isRecord(row?.cells)) {
    return Object.entries(row.cells)
      .map(([label, value]) => ({
        label,
        role: getColumnRole(label),
        value: stringifyCellValue(value),
      }))
      .filter((field) => field.value);
  }

  if (isRecord(row?.values)) {
    return Object.entries(row.values)
      .map(([label, value]) => ({
        label,
        role: getColumnRole(label),
        value: stringifyCellValue(value),
      }))
      .filter((field) => field.value);
  }

  if (isRecord(row)) {
    return Object.entries(row)
      .filter(([key]) => key !== "id")
      .map(([label, value]) => ({
        label,
        role: getColumnRole(label),
        value: stringifyCellValue(value),
      }))
      .filter((field) => field.value);
  }

  const value = stringifyCellValue(row);

  return value
    ? [
        {
          label: "Value",
          role: "detail",
          value,
        },
      ]
    : [];
}

function getFieldValue(fields, roles) {
  const roleSet = new Set(roles);
  const field = fields.find((entry) => roleSet.has(entry.role));

  return field?.value || "";
}

function getFieldValues(fields, roles) {
  const roleSet = new Set(roles);

  return fields
    .filter((entry) => roleSet.has(entry.role))
    .map((entry) => entry.value)
    .filter(Boolean);
}

function getDisplayName(rowInfo) {
  return (
    getFieldValue(rowInfo.fields, ["name"]) ||
    getFieldValue(rowInfo.fields, ["sku"]) ||
    getFieldValue(rowInfo.fields, ["id"]) ||
    rowInfo.fields[0]?.value ||
    "Позиция"
  );
}

function createSearchableTable(source, sourceKind) {
  const tableData =
    sourceKind === "general" && isRecord(source.data?.table)
      ? source.data.table
      : source;
  const columns = Array.isArray(tableData.columns) ? tableData.columns : [];
  const rows = Array.isArray(tableData.rows) ? tableData.rows : [];
  const mode = normalizeSourceMode(source.mode);

  if (rows.length === 0) {
    return null;
  }

  return {
    id: `${sourceKind}:${source.id}`,
    name: source.name,
    type: source.type || "table",
    mode,
    priority: sourceModeConfig[mode].priority,
    sheetName: source.sheetName || tableData.sheetName || "Sheet 1",
    columns,
    rows,
  };
}

function collectSearchableTables(generalSources, tables) {
  return [
    ...generalSources
      .filter((source) => source.type === "table" && isRecord(source.data?.table))
      .map((source) => createSearchableTable(source, "general")),
    ...tables.map((table) => createSearchableTable(table, "table")),
  ].filter(Boolean);
}

function getSearchableRows(knowledgeContext) {
  const searchableTables = Array.isArray(knowledgeContext?.searchableTables)
    ? knowledgeContext.searchableTables
    : [];

  return searchableTables.flatMap((table) =>
    table.rows
      .map((row, index) => {
        const fields = getRowFields(row, table.columns);
        const rowText = normalizeRowForPrompt(row, table.columns);

        if (!rowText || fields.length === 0) {
          return null;
        }

        return {
          tableId: table.id,
          tableName: table.name,
          priority: table.priority,
          index,
          fields,
          rowText,
          nameText: getFieldValues(fields, ["name"]).join(" "),
          brandText: getFieldValues(fields, ["brand"]).join(" "),
          skuText: getFieldValues(fields, ["sku"]).join(" "),
          idText: getFieldValues(fields, ["id"]).join(" "),
          categoryText: getFieldValues(fields, ["category"]).join(" "),
          statusText: getFieldValues(fields, ["status"]).join(" "),
          stockText: getFieldValues(fields, ["stock"]).join(" "),
        };
      })
      .filter(Boolean),
  );
}

function hasStrictSearchTerm(term) {
  return /[a-z0-9]/i.test(term) || term.length >= 6;
}

function getWeightedTermMatch(text, term, weight) {
  return normalizedTextIncludesTerm(text, term) ? weight : 0;
}

function scoreProductRow(rowInfo, searchTerms) {
  let score = 0;
  const matchedTerms = [];

  searchTerms.forEach((term) => {
    const termScore =
      getWeightedTermMatch(rowInfo.skuText, term, 6) ||
      getWeightedTermMatch(rowInfo.idText, term, 6) ||
      getWeightedTermMatch(rowInfo.nameText, term, 5) ||
      getWeightedTermMatch(rowInfo.brandText, term, 4) ||
      getWeightedTermMatch(rowInfo.categoryText, term, 2) ||
      getWeightedTermMatch(rowInfo.rowText, term, 1);

    if (termScore > 0) {
      score += termScore;
      matchedTerms.push(term);
    }
  });

  if (
    searchTerms.length > 1 &&
    searchTerms.every((term) => normalizedTextIncludesTerm(rowInfo.nameText, term))
  ) {
    score += searchTerms.length * 2;
  }

  return {
    ...rowInfo,
    score,
    matchedTerms,
    matchRatio:
      searchTerms.length === 0 ? 0 : matchedTerms.length / searchTerms.length,
  };
}

function isExactProductMatch(scoredRow, searchTerms) {
  if (searchTerms.length === 0 || scoredRow.score < directProductMinScore) {
    return false;
  }

  const strictTerms = searchTerms.filter(hasStrictSearchTerm);
  const matchedStrictTerms = strictTerms.every((term) =>
    scoredRow.matchedTerms.includes(term),
  );

  return (
    matchedStrictTerms &&
    scoredRow.matchRatio >=
      (searchTerms.length <= 2 ? directProductMinMatchRatio : 0.67)
  );
}

function rankProductRows(rows, searchTerms) {
  return rows
    .map((row) => scoreProductRow(row, searchTerms))
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }

      if (right.priority !== left.priority) {
        return right.priority - left.priority;
      }

      if (left.tableName !== right.tableName) {
        return left.tableName.localeCompare(right.tableName);
      }

      return left.index - right.index;
    });
}

function inferQueryCategory(text, searchTerms) {
  const queryText = [text, ...searchTerms].join(" ");

  return categoryHints.find((hint) =>
    hint.terms.some((term) => normalizedTextIncludesTerm(queryText, term)),
  );
}

function rowMatchesCategory(rowInfo, categoryHint) {
  if (!categoryHint) {
    return false;
  }

  return (
    normalizedTextIncludesTerm(rowInfo.categoryText, categoryHint.category) ||
    categoryHint.terms.some((term) =>
      normalizedTextIncludesTerm(rowInfo.categoryText, term),
    )
  );
}

function parseStockNumber(stockText) {
  const match = getString(stockText).replace(/\s/g, "").match(/-?\d+/);

  return match ? Number(match[0]) : null;
}

function isLikelyAvailable(rowInfo) {
  const normalizedStatus = normalizeQueryText(rowInfo.statusText);
  const stockNumber = parseStockNumber(rowInfo.stockText);

  if (/(неактив|inactive|disabled|archived)/.test(normalizedStatus)) {
    return false;
  }

  return stockNumber === null || stockNumber > 0;
}

function sortAvailableRows(left, right) {
  const leftAvailable = isLikelyAvailable(left) ? 1 : 0;
  const rightAvailable = isLikelyAvailable(right) ? 1 : 0;

  if (rightAvailable !== leftAvailable) {
    return rightAvailable - leftAvailable;
  }

  if (right.priority !== left.priority) {
    return right.priority - left.priority;
  }

  return left.index - right.index;
}

function getAlternativeRows(rows, rankedRows, categoryHint, exactRows) {
  const exactRowKeys = new Set(
    exactRows.map((row) => `${row.tableId}:${row.index}`),
  );
  const byCategory = categoryHint
    ? rows
        .filter((row) => !exactRowKeys.has(`${row.tableId}:${row.index}`))
        .filter((row) => rowMatchesCategory(row, categoryHint))
        .sort(sortAvailableRows)
    : [];

  if (byCategory.length > 0) {
    return byCategory.slice(0, directProductAlternativeLimit);
  }

  const partialMatches = rankedRows
    .filter((row) => row.score > 0)
    .filter((row) => !exactRowKeys.has(`${row.tableId}:${row.index}`))
    .slice(0, directProductAlternativeLimit);

  if (partialMatches.length > 0) {
    return partialMatches;
  }

  return rows.sort(sortAvailableRows).slice(0, directProductAlternativeLimit);
}

function getRequestedItemLabel(text, sourceLabels) {
  let label = getString(text);

  sourceLabels.forEach((sourceLabel) => {
    const escapedLabel = sourceLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    label = label.replace(new RegExp(escapedLabel, "gi"), " ");
  });

  return (
    label
      .replace(/(у тебя есть|есть ли|в наличии|найди|покажи|подбери|ищу)/gi, " ")
      .replace(/(какая цена|сколько стоит|цена|стоимость|товар|товары|продукт|каталог|ассортимент)/gi, " ")
      .replace(/(что можешь посоветовать|что посоветуешь|посоветуй|посоветовать|порекомендуй|лучше купить|что взять|какой|какую|какие)/gi, " ")
      .replace(/(подробнее|детали|детально|детальнее|инфо|информация|характеристики|полностью|ну)/gi, " ")
      .replace(/[?!.,;:]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "эту позицию"
  );
}

function isDetailedProductQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(подробнее|детал|характерист|полност|вся инф|все данные|more info|details|full info)/.test(
    normalizedText,
  );
}

function isStockCountQuery(text) {
  const normalizedText = normalizeQueryText(text);

  return /(остат|сколько.*(есть|остал|на складе)|колич|qty|stock count|how many)/.test(
    normalizedText,
  );
}

function isStatusQuery(text) {
  return /(статус|status)/.test(normalizeQueryText(text));
}

function isSkuQuery(text) {
  return /(артикул|код|sku|product id|id товара)/.test(normalizeQueryText(text));
}

function isBrandQuery(text) {
  return /(бренд|производител|brand|maker|manufacturer)/.test(
    normalizeQueryText(text),
  );
}

function isCategoryQuery(text) {
  return /(категор|раздел|тип|category|section)/.test(normalizeQueryText(text));
}

function getProductFormatOptions(text, overrides = {}) {
  const allDetails = isDetailedProductQuery(text);
  const includePrice =
    overrides.includePrice ?? (allDetails || isPriceQuery(text) || Boolean(overrides.defaultPrice));
  const includeAvailability =
    overrides.includeAvailability ?? (allDetails || isAvailabilityQuery(text));

  return {
    includePrice,
    includeAvailability,
    includeSku: overrides.includeSku ?? (allDetails || isSkuQuery(text)),
    includeBrand: overrides.includeBrand ?? (allDetails || isBrandQuery(text)),
    includeCategory: overrides.includeCategory ?? (allDetails || isCategoryQuery(text)),
    includeStockCount:
      overrides.includeStockCount ?? (allDetails || isStockCountQuery(text)),
    includeStatus: overrides.includeStatus ?? (allDetails || isStatusQuery(text)),
  };
}

function getAvailableProductCategories(rows, limit = 4) {
  return unique(
    rows
      .map((row) => getFieldValue(row.fields, ["category"]))
      .filter(Boolean),
  ).slice(0, limit);
}

function getAvailableProductBrands(rows, limit = 4) {
  return unique(
    rows
      .map((row) => getFieldValue(row.fields, ["brand"]))
      .filter(Boolean),
  ).slice(0, limit);
}

function getProductScopeText(rows, isRussian) {
  if (rows.length === 0) {
    return "";
  }

  const categories = getAvailableProductCategories(rows);
  const brands = getAvailableProductBrands(rows);

  if (isRussian) {
    if (categories.length > 0) {
      return `Ориентируюсь по категориям: ${formatNaturalList(categories)}.`;
    }

    if (brands.length > 0) {
      return `Ориентируюсь по брендам: ${formatNaturalList(brands)}.`;
    }

    return "Могу искать товары, цены и наличие.";
  }

  if (categories.length > 0) {
    return `I can work with categories like ${formatNaturalList(
      categories,
      "",
      "and",
    )}.`;
  }

  if (brands.length > 0) {
    return `I can work with brands like ${formatNaturalList(brands, "", "and")}.`;
  }

  return "I can search products, prices, and availability.";
}

function formatProductRow(rowInfo, options = {}) {
  const name = getDisplayName(rowInfo);
  const sku = getFieldValue(rowInfo.fields, ["sku"]);
  const productId = getFieldValue(rowInfo.fields, ["id"]);
  const brand = getFieldValue(rowInfo.fields, ["brand"]);
  const category = getFieldValue(rowInfo.fields, ["category"]);
  const price = getFieldValue(rowInfo.fields, ["price"]);
  const stock = getFieldValue(rowInfo.fields, ["stock"]);
  const status = getFieldValue(rowInfo.fields, ["status"]);
  const details = [];

  if (
    options.includeSku &&
    sku &&
    !normalizeQueryText(name).includes(normalizeQueryText(sku))
  ) {
    details.push(`арт. ${sku}`);
  } else if (
    options.includeSku &&
    productId &&
    !normalizeQueryText(name).includes(normalizeQueryText(productId))
  ) {
    details.push(`ID ${productId}`);
  }

  if (
    options.includeBrand &&
    brand &&
    !normalizeQueryText(name).includes(normalizeQueryText(brand))
  ) {
    details.push(brand);
  }

  if (options.includeCategory && category) {
    details.push(category);
  }

  if (options.includePrice && price) {
    details.push(price);
  }

  if (options.includeStockCount && stock) {
    details.push(`остаток: ${stock}`);
  } else if (options.includeAvailability) {
    details.push(isLikelyAvailable(rowInfo) ? "в наличии" : "нет в наличии");
  }

  if (options.includeStatus && status) {
    details.push(`статус: ${status}`);
  }

  return details.length > 0 ? `${name} (${details.join(", ")})` : name;
}

function formatProductBullets(rows, options = {}) {
  return rows.map((row) => `- ${formatProductRow(row, options)}`).join("\n");
}

function buildDirectCapabilityReply(context, knowledgeContext) {
  const inboundText = getString(context.inboundMessage.text);
  const isRussian = isRussianText(inboundText);
  const rows = getSearchableRows(knowledgeContext);
  const hasKnowledge = Boolean(getString(knowledgeContext.text));
  const scopeText = getProductScopeText(rows, isRussian);

  if (isRussian) {
    if (!hasKnowledge && rows.length === 0) {
      return "Пока у меня нет базы. Когда появятся товары или тексты, смогу быстро искать, сравнивать и отвечать по ним.";
    }

    return [
      "Могу найти товар, подсказать цену или наличие, сравнить варианты и помочь выбрать под бюджет.",
      scopeText,
      "Напишите, что ищете.",
    ]
      .filter(Boolean)
      .join(" ");
  }

  if (!hasKnowledge && rows.length === 0) {
    return "No knowledge base is connected yet. Once products or texts are added, I can search, compare, and answer from them.";
  }

  return [
    "I can find products, check price or availability, compare options, and help choose by budget.",
    scopeText,
    "Tell me what you are looking for.",
  ]
    .filter(Boolean)
    .join(" ");
}

function buildDirectGreetingReply(context, knowledgeContext) {
  const inboundText = getString(context.inboundMessage.text);
  const isRussian = isRussianText(inboundText);
  const rows = getSearchableRows(knowledgeContext);
  const hasKnowledge = Boolean(getString(knowledgeContext.text));
  const scopeText = getProductScopeText(rows, isRussian);

  if (isRussian) {
    return hasKnowledge || rows.length > 0
      ? `Привет! Помогу найти товар, проверить цену или подобрать вариант. ${scopeText} Что ищете?`
      : "Привет! Пока у меня нет базы для точных ответов.";
  }

  return hasKnowledge || rows.length > 0
    ? `Hi! I can find a product, check a price, or help pick an option. ${scopeText} What are you looking for?`
    : "Hi! I do not have a knowledge base for exact answers yet.";
}

function buildProductListReply(rows, isRussian, queryText) {
  const topRows = [...rows]
    .sort(sortAvailableRows)
    .slice(0, directProductListLimit);
  const moreCount = Math.max(0, rows.length - topRows.length);
  const categories = getAvailableProductCategories(rows);
  const formatOptions = getProductFormatOptions(queryText, {
    includeAvailability: false,
  });

  if (isRussian) {
    return [
      `Сейчас вижу ${rows.length} позиций. Вот несколько:`,
      formatProductBullets(topRows, formatOptions),
      moreCount > 0
        ? `Еще ${moreCount}. Могу сузить по категории, бренду или бюджету.`
        : categories.length > 0
          ? `Могу сузить по категории: ${formatNaturalList(categories)}.`
          : "Могу проверить конкретную позицию по названию, бренду или артикулу.",
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    `I see ${rows.length} items. Here are a few:`,
    formatProductBullets(topRows, formatOptions),
    moreCount > 0
      ? `${moreCount} more. I can narrow this by category, brand, or budget.`
      : categories.length > 0
        ? `I can narrow this by category: ${formatNaturalList(
            categories,
            "",
            "and",
          )}.`
        : "I can check a specific item by name, brand, or SKU.",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildProductMatchReply(exactRows, isRussian, queryText) {
  const visibleRows = exactRows.slice(0, directProductMatchLimit);
  const hiddenCount = Math.max(0, exactRows.length - visibleRows.length);

  if (isRussian) {
    if (visibleRows.length === 1) {
      const formatOptions = getProductFormatOptions(queryText, {
        defaultPrice: true,
        includeAvailability:
          isAvailabilityQuery(queryText) && !isStockCountQuery(queryText),
      });
      const prefix = isDetailedProductQuery(queryText)
        ? "Вот данные"
        : isAvailabilityQuery(queryText) &&
            !isStockCountQuery(queryText) &&
            !isStatusQuery(queryText) &&
            !isSkuQuery(queryText)
          ? "Да, есть"
          : "Нашел";

      return `${prefix}: ${formatProductRow(visibleRows[0], formatOptions)}.`;
    }

    const formatOptions = getProductFormatOptions(queryText, {
      includeAvailability: false,
    });

    return [
      `Нашел ${exactRows.length} подходящие позиции:`,
      formatProductBullets(visibleRows, formatOptions),
      hiddenCount > 0
        ? `Еще ${hiddenCount}. Могу сузить по категории, цене или артикулу.`
        : "Могу помочь выбрать из них по бюджету или категории.",
    ]
      .filter(Boolean)
      .join("\n");
  }

  if (visibleRows.length === 1) {
    const formatOptions = getProductFormatOptions(queryText, {
      defaultPrice: true,
      includeAvailability:
        isAvailabilityQuery(queryText) && !isStockCountQuery(queryText),
    });
    const prefix = isDetailedProductQuery(queryText)
      ? "Here are the details"
      : isAvailabilityQuery(queryText) &&
          !isStockCountQuery(queryText) &&
          !isStatusQuery(queryText) &&
          !isSkuQuery(queryText)
        ? "Yes, it is available"
        : "I found it";

    return `${prefix}: ${formatProductRow(visibleRows[0], formatOptions)}.`;
  }

  const formatOptions = getProductFormatOptions(queryText, {
    includeAvailability: false,
  });

  return [
    `I found ${exactRows.length} matching items:`,
    formatProductBullets(visibleRows, formatOptions),
    hiddenCount > 0
      ? `${hiddenCount} more. I can narrow this by category, price, or SKU.`
      : "I can help choose between them by budget or category.",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildProductNotFoundReply({
  requestedItemLabel,
  alternatives,
  categoryHint,
  isRussian,
  queryText,
}) {
  const categoryAlternatives =
    categoryHint &&
    alternatives.some((row) => rowMatchesCategory(row, categoryHint));
  const alternativeIntro = categoryAlternatives
    ? "Из похожего есть:"
    : "Могу предложить похожее:";
  const formatOptions = getProductFormatOptions(queryText, {
    includeAvailability: false,
  });
  const notFoundText =
    requestedItemLabel === "эту позицию"
      ? "Такую позицию не нашел."
      : `${requestedItemLabel} не нашел.`;

  if (isRussian) {
    return [
      notFoundText,
      alternatives.length > 0 ? alternativeIntro : "",
      alternatives.length > 0 ? formatProductBullets(alternatives, formatOptions) : "",
      alternatives.length > 0
        ? "Могу поискать точнее по артикулу, бренду или категории."
        : "Уточните название, бренд или артикул.",
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    `I did not find ${requestedItemLabel}.`,
    alternatives.length > 0 ? "Available alternatives:" : "",
    alternatives.length > 0 ? formatProductBullets(alternatives, formatOptions) : "",
    alternatives.length > 0
      ? "I can search more precisely by SKU, brand, or category."
      : "Please clarify the name, brand, or SKU.",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildDirectRecommendationReply(context, knowledgeContext) {
  const inboundText = getString(context.inboundMessage.text);
  const isRussian = isRussianText(inboundText);
  const sourceLabels = getKnowledgeSourceLabels(knowledgeContext);
  const rows = getSearchableRows(knowledgeContext);

  if (rows.length === 0) {
    return null;
  }

  const searchTerms = getSearchTerms(inboundText, sourceLabels);
  const rankedRows = rankProductRows(rows, searchTerms);
  const matchedRows =
    searchTerms.length > 0
      ? rankedRows
          .filter((row) => row.score > 0)
          .sort((left, right) => {
            const leftAvailable = isLikelyAvailable(left) ? 1 : 0;
            const rightAvailable = isLikelyAvailable(right) ? 1 : 0;

            if (rightAvailable !== leftAvailable) {
              return rightAvailable - leftAvailable;
            }

            if (right.score !== left.score) {
              return right.score - left.score;
            }

            if (right.priority !== left.priority) {
              return right.priority - left.priority;
            }

            return left.index - right.index;
          })
          .slice(0, 3)
      : [];
  const categories = getAvailableProductCategories(rows);
  const formatOptions = getProductFormatOptions(inboundText, {
    defaultPrice: true,
    includeAvailability: true,
  });

  if (matchedRows.length === 0) {
    const scopeText =
      categories.length > 0
        ? `Сейчас могу ориентироваться по категориям: ${formatNaturalList(
            categories,
          )}.`
        : "Могу подобрать по категории, бренду или бюджету.";

    return {
      kind: "recommendation_clarify",
      text: isRussian
        ? `Могу подобрать. Что важнее: категория, бюджет или бренд? ${scopeText}`
        : "I can help choose. What matters most: category, budget, or brand?",
      metadata: {
        searchTerms,
      },
    };
  }

  if (matchedRows.length === 1) {
    const itemLabel = getRequestedItemLabel(inboundText, sourceLabels);
    const productText = formatProductRow(matchedRows[0], formatOptions);

    return {
      kind: "recommendation_single",
      text: isRussian
        ? `По запросу "${itemLabel}" вижу ${productText}. Если важны бюджет, бренд или конкретные функции, скажите - подберу точнее.`
        : `For this request, I see ${productText}. If budget, brand, or specific features matter, tell me and I will narrow it down.`,
      metadata: {
        searchTerms,
        matchedRows: 1,
      },
    };
  }

  return {
    kind: "recommendation_options",
    text: isRussian
      ? [
          "Я бы начал с этих вариантов:",
          formatProductBullets(matchedRows, formatOptions),
          "Что важнее: бюджет, бренд или наличие?",
        ].join("\n")
      : [
          "I would start with these options:",
          formatProductBullets(matchedRows, formatOptions),
          "What matters most: budget, brand, or availability?",
        ].join("\n"),
    metadata: {
      searchTerms,
      matchedRows: matchedRows.length,
    },
  };
}

function buildDirectProductReply(context, knowledgeContext) {
  const inboundText = getString(context.inboundMessage.text);
  const isRussian = isRussianText(inboundText);
  const sourceLabels = getKnowledgeSourceLabels(knowledgeContext);
  const rows = getSearchableRows(knowledgeContext);
  const searchTerms = getSearchTerms(inboundText, sourceLabels);
  const categoryHint = inferQueryCategory(inboundText, searchTerms);
  const hasProductIntent =
    isProductQuery(inboundText) ||
    isProductListQuery(inboundText) ||
    isPriceQuery(inboundText) ||
    isAvailabilityQuery(inboundText) ||
    isRecommendationQuery(inboundText);

  if (rows.length === 0) {
    if (!hasProductIntent || getString(knowledgeContext.text)) {
      return null;
    }

    return {
      kind: "product_no_table",
      text: isRussian
        ? "Пока не вижу товарной базы для точного ответа."
        : "I do not see a product base for an exact answer yet.",
      metadata: {
        searchTerms,
      },
    };
  }

  const rankedRows = rankProductRows(rows, searchTerms);
  const exactRows = rankedRows.filter((row) =>
    isExactProductMatch(row, searchTerms),
  );

  if (isRecommendationQuery(inboundText)) {
    return buildDirectRecommendationReply(context, knowledgeContext);
  }

  if (searchTerms.length > 0 && exactRows.length > 0) {
    return {
      kind: "product_match",
      text: buildProductMatchReply(exactRows, isRussian, inboundText),
      metadata: {
        searchTerms,
        matchedRows: exactRows.length,
      },
    };
  }

  if (isProductListQuery(inboundText) && searchTerms.length === 0) {
    return {
      kind: "product_list",
      text: buildProductListReply(rows, isRussian, inboundText),
      metadata: {
        listedRows: Math.min(rows.length, directProductListLimit),
      },
    };
  }

  const shouldAnswerMissingProduct =
    hasProductIntent &&
    searchTerms.length > 0 &&
    (isProductQuery(inboundText) ||
      isPriceQuery(inboundText) ||
      categoryHint ||
      searchTerms.length > 1 ||
      searchTerms.some(hasStrictSearchTerm));

  if (!shouldAnswerMissingProduct) {
    return null;
  }

  const alternatives = getAlternativeRows(
    rows,
    rankedRows,
    categoryHint,
    exactRows,
  );

  return {
    kind: "product_not_found",
    text: buildProductNotFoundReply({
      requestedItemLabel: getRequestedItemLabel(inboundText, sourceLabels),
      alternatives,
      categoryHint,
      isRussian,
      queryText: inboundText,
    }),
    metadata: {
      searchTerms,
      alternatives: alternatives.length,
      inferredCategory: categoryHint?.category || null,
    },
  };
}

function buildDirectTelegramReply(context, knowledgeContext) {
  const inboundText = getString(context.inboundMessage.text);

  if (!inboundText) {
    return null;
  }

  if (isGreetingQuery(inboundText)) {
    return {
      kind: "greeting",
      text: buildDirectGreetingReply(context, knowledgeContext),
      metadata: {},
    };
  }

  if (isRecommendationQuery(inboundText)) {
    const recommendationReply = buildDirectRecommendationReply(
      context,
      knowledgeContext,
    );

    if (recommendationReply) {
      return recommendationReply;
    }
  }

  if (isCapabilityQuery(inboundText)) {
    return {
      kind: "capability",
      text: buildDirectCapabilityReply(context, knowledgeContext),
      metadata: {},
    };
  }

  return buildDirectProductReply(context, knowledgeContext);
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
  const rowsForSelection =
    searchTerms.length > 0
      ? scoredRows.filter((row) => row.relevance > 0)
      : scoredRows;
  const selectedRows = rowsForSelection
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
      : searchTerms.length > 0
        ? "No matching rows for the current query."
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
  const searchTerms = getSearchTerms(queryText);
  const searchableTables = collectSearchableTables(generalSources, tables);
  const entries = [
    ...generalSources.map((source) =>
      createKnowledgeEntry(source, queryText, "general"),
    ),
    ...tables.map((table) => createKnowledgeEntry(table, queryText, "table")),
  ]
    .filter((entry) => getString(entry.body))
    .sort((left, right) => {
      if (searchTerms.length > 0 && right.relevance !== left.relevance) {
        return right.relevance - left.relevance;
      }

      if (right.priority !== left.priority) {
        return right.priority - left.priority;
      }

      if (searchTerms.length === 0 && right.relevance !== left.relevance) {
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
    searchableTables,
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
    `You are ${agentName}, a natural online manager replying to Telegram users.`,
    "Platform-wide rule: answer only inside the role, permissions, and connected knowledge configured for this agent.",
    "The connected knowledge context is the only source of truth for products, prices, documents, policies, schedules, services, and business facts.",
    "Do not advertise broad model abilities. If the user asks what you can do, describe only what this agent is allowed to do from its description and connected knowledge.",
    "If the connected knowledge does not contain the answer, say that you do not see that information and ask one focused follow-up question.",
    "Do not guess, invent, or fill gaps from general world knowledge. Do not provide generic capability lists like searching, translating, planning, coding, or brainstorming unless those tasks are explicitly allowed by the agent description or sources.",
    "Use conversation memory only for continuity with this Telegram user, not as factual product or document knowledge unless it is supported by the connected knowledge.",
    "Return only the final user-visible answer.",
    "Never output hidden reasoning, chain-of-thought, analysis, XML tags, or <think> tags.",
    "Answer naturally in the user's language when possible.",
    "Be concise, warm, and practical like a human store manager. Keep most replies to 1-3 short sentences unless the user asks for a list.",
    "Do not say phrases like 'connected sources', 'connected knowledge', 'database table', or internal source names to the user unless they explicitly ask about data sources.",
    "For product questions, search the connected rows by name, brand, SKU, category, price, and stock. If there is no exact match, say so clearly and suggest close alternatives only when the connected context supports them.",
    "For product matches, do not dump every field. By default mention only the product name and price when useful. Give SKU/article, exact stock count, status, category, or every field only when the user asks for that detail.",
    "For availability questions, say whether it is available without giving the exact stock count unless the user asks how many are left.",
    "For recommendations, use the available product rows to give a practical starting point. If the user's criteria are unclear, ask one focused question about budget, category, brand, use case, or must-have feature; if you already see a likely option, mention it briefly before asking.",
    "Do not mention internal systems, queues, database tables, Redis, BullMQ, Groq, or Telegram webhook internals.",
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

async function sendDirectTelegramReply({
  context,
  knowledgeContext,
  directReply,
  botToken,
  jobData,
  jobMeta,
}) {
  const replyText = fitTelegramMessageText(directReply.text);
  const completionTokensEstimate = estimateTokensFromText(replyText);
  const replyRunId = await telegramAiReplyModel.insertAiRun({
    context,
    runType: "telegram_reply",
    jobId: jobMeta.id || null,
    promptTokensEstimate: 0,
    completionTokensEstimate,
    totalTokensEstimate: completionTokensEstimate,
    maxPromptTokens: 0,
    maxCompletionTokens: 0,
    knowledgeSourceCount: knowledgeContext.sourceCount,
    metadata: {
      telegramUpdateId: jobData.telegramUpdateId || null,
      directReply: {
        kind: directReply.kind,
        ...directReply.metadata,
      },
      skippedGroq: true,
      skippedMemoryUpdate: true,
      knowledgeSources: knowledgeContext.entries,
    },
  });

  try {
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
          provider: "deterministic",
          directReplyKind: directReply.kind,
          jobId: jobMeta.id || null,
          promptTokensEstimate: 0,
          completionTokensEstimate,
          knowledgeSourceCount: knowledgeContext.sourceCount,
          skippedGroq: true,
          skippedMemoryUpdate: true,
        },
      });

    await telegramAiReplyModel.updateAiRun(replyRunId, {
      status: "succeeded",
      outboundMessageId,
      completionTokensEstimate,
      totalTokensEstimate: completionTokensEstimate,
      metadata: {
        directReplySent: true,
      },
    });

    return {
      sent: Boolean(outboundMessageId),
      outboundMessageId,
      knowledgeSourceCount: knowledgeContext.sourceCount,
      directReplyKind: directReply.kind,
      memoryTopicId: null,
    };
  } catch (error) {
    await telegramAiReplyModel.updateAiRun(replyRunId, {
      status: "failed",
      error: getErrorMessage(error),
    });

    throw error;
  }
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
  const knowledgeContext = await loadKnowledgeContext(context);
  const directReply = buildDirectTelegramReply(context, knowledgeContext);

  if (directReply) {
    return sendDirectTelegramReply({
      context,
      knowledgeContext,
      directReply,
      botToken,
      jobData,
      jobMeta,
    });
  }

  const [history, activeMemoryTopic] = await Promise.all([
    telegramAiReplyModel.listConversationMessages(
      context.conversation.id,
      env.ai.maxHistoryMessages,
    ),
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
