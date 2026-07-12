const telegramApiBaseUrl = "https://api.telegram.org";
const defaultTimeoutMs = 8000;

class TelegramApiError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function getString(value) {
  return typeof value === "string" ? value : "";
}

function getIdString(value) {
  if (typeof value === "number" && Number.isSafeInteger(value)) {
    return String(value);
  }

  if (typeof value === "string" && value.trim()) {
    return value.trim();
  }

  return null;
}

function getBoolean(value) {
  return typeof value === "boolean" ? value : false;
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function normalizeTelegramBot(result) {
  const firstName = getString(result.first_name).trim();
  const lastName = getString(result.last_name).trim();
  const username = getString(result.username).trim();
  const displayName = [firstName, lastName].filter(Boolean).join(" ");

  return {
    botId: String(result.id),
    username: username || null,
    displayName: displayName || username || "Telegram Bot",
    canJoinGroups: getBoolean(result.can_join_groups),
    canReadAllGroupMessages: getBoolean(result.can_read_all_group_messages),
    supportsInlineQueries: getBoolean(result.supports_inline_queries),
  };
}

function normalizeTelegramSentMessage(result) {
  const messageId = getIdString(result.message_id);

  if (!messageId) {
    throw new TelegramApiError(
      502,
      "Telegram message response did not include message id.",
    );
  }

  const date =
    typeof result.date === "number" && Number.isSafeInteger(result.date)
      ? new Date(result.date * 1000)
      : new Date();

  return {
    messageId,
    sentAt: date,
    rawMessage: result,
  };
}

function getTelegramFailure(
  payload,
  responseStatus,
  fallbackMessage = "Telegram API returned an unexpected response.",
) {
  const errorCode = isRecord(payload) ? payload.error_code : null;

  if (responseStatus === 401 || responseStatus === 404 || errorCode === 401) {
    return new TelegramApiError(400, "Telegram bot token is invalid.");
  }

  return new TelegramApiError(502, fallbackMessage);
}

async function requestTelegramBotApi(
  botToken,
  method,
  body = {},
  timeoutMs = defaultTimeoutMs,
) {
  const token = typeof botToken === "string" ? botToken.trim() : "";

  if (!token) {
    throw new TelegramApiError(400, "Telegram bot token is required.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;

  try {
    response = await fetch(`${telegramApiBaseUrl}/bot${token}/${method}`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new TelegramApiError(504, "Telegram API request timed out.");
    }

    throw new TelegramApiError(502, "Unable to reach Telegram API.");
  } finally {
    clearTimeout(timeout);
  }

  const payload = parseJson(await response.text());

  return { response, payload };
}

async function verifyTelegramBotToken(botToken, timeoutMs = defaultTimeoutMs) {
  const { response, payload } = await requestTelegramBotApi(
    botToken,
    "getMe",
    {},
    timeoutMs,
  );

  if (
    !response.ok ||
    !isRecord(payload) ||
    payload.ok !== true ||
    !isRecord(payload.result)
  ) {
    throw getTelegramFailure(payload, response.status);
  }

  return normalizeTelegramBot(payload.result);
}

async function setTelegramWebhook(
  botToken,
  { url, secretToken },
  timeoutMs = defaultTimeoutMs,
) {
  const webhookUrl = getString(url).trim();
  const webhookSecretToken = getString(secretToken).trim();

  if (!webhookUrl) {
    throw new TelegramApiError(500, "Telegram webhook URL is not configured.");
  }

  if (!webhookSecretToken) {
    throw new TelegramApiError(500, "Telegram webhook secret is not configured.");
  }

  const { response, payload } = await requestTelegramBotApi(
    botToken,
    "setWebhook",
    {
      url: webhookUrl,
      secret_token: webhookSecretToken,
      allowed_updates: ["message"],
    },
    timeoutMs,
  );

  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    throw getTelegramFailure(
      payload,
      response.status,
      "Telegram webhook registration failed.",
    );
  }

  return true;
}

async function deleteTelegramWebhook(botToken, timeoutMs = defaultTimeoutMs) {
  const { response, payload } = await requestTelegramBotApi(
    botToken,
    "deleteWebhook",
    { drop_pending_updates: false },
    timeoutMs,
  );

  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    throw getTelegramFailure(
      payload,
      response.status,
      "Telegram webhook removal failed.",
    );
  }

  return true;
}

async function sendTelegramMessage(
  botToken,
  { chatId, text },
  timeoutMs = defaultTimeoutMs,
) {
  const telegramChatId = getString(chatId).trim();
  const messageText = getString(text).trim();

  if (!telegramChatId) {
    throw new TelegramApiError(500, "Telegram chat id is required.");
  }

  if (!messageText) {
    throw new TelegramApiError(500, "Telegram message text is required.");
  }

  const { response, payload } = await requestTelegramBotApi(
    botToken,
    "sendMessage",
    {
      chat_id: telegramChatId,
      text: messageText,
    },
    timeoutMs,
  );

  if (
    !response.ok ||
    !isRecord(payload) ||
    payload.ok !== true ||
    !isRecord(payload.result)
  ) {
    throw getTelegramFailure(
      payload,
      response.status,
      "Telegram message sending failed.",
    );
  }

  return normalizeTelegramSentMessage(payload.result);
}

module.exports = {
  TelegramApiError,
  deleteTelegramWebhook,
  sendTelegramMessage,
  setTelegramWebhook,
  verifyTelegramBotToken,
};
