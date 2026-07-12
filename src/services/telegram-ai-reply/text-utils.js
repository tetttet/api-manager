const telegramReplyConfig = require("./config");

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function getString(value, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

function getTokenBudgetChars(tokenBudget) {
  return Math.max(
    0,
    tokenBudget * telegramReplyConfig.tokens.estimatedCharsPerToken,
  );
}

function estimateTokensFromText(value) {
  return Math.ceil(
    getString(value).length / telegramReplyConfig.tokens.estimatedCharsPerToken,
  );
}

function estimateTokensFromMessages(messages) {
  return messages.reduce(
    (total, message) =>
      total +
      estimateTokensFromText(message.content) +
      estimateTokensFromText(message.role),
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

  if (publicText.length <= telegramReplyConfig.telegram.maxMessageLength) {
    return publicText;
  }

  return truncateText(publicText, telegramReplyConfig.telegram.safeMessageLength);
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

function getErrorMessage(error) {
  return error instanceof Error ? error.message : "Unknown error";
}

module.exports = {
  estimateTokensFromMessages,
  estimateTokensFromText,
  fitTelegramMessageText,
  formatNaturalList,
  getErrorMessage,
  getString,
  getTermVariants,
  getTokenBudgetChars,
  isRecord,
  isRussianText,
  normalizeQueryText,
  normalizedTextIncludesTerm,
  stripReasoning,
  tokenizeSearchText,
  truncateByTokens,
  truncateText,
  unique,
};
