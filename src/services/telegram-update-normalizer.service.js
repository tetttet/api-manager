function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function getString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function getNullableString(value) {
  const stringValue = getString(value);

  return stringValue || null;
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

function getSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value)
    ? value
    : null;
}

function buildPersonDisplayName(person) {
  const firstName = getString(person.first_name);
  const lastName = getString(person.last_name);
  const username = getString(person.username);
  const displayName = [firstName, lastName].filter(Boolean).join(" ");

  return displayName || username || null;
}

function buildChatDisplayName(chat) {
  return (
    getNullableString(chat.title) ||
    buildPersonDisplayName(chat) ||
    getNullableString(chat.username)
  );
}

function getTelegramMessage(update) {
  if (isRecord(update.message)) {
    return update.message;
  }

  return null;
}

function getTelegramMessageType(message) {
  const supportedTypes = [
    "text",
    "photo",
    "document",
    "video",
    "audio",
    "voice",
    "sticker",
    "animation",
    "video_note",
    "location",
    "contact",
    "poll",
    "dice",
  ];

  return supportedTypes.find((key) => message[key] !== undefined) || "unknown";
}

function getTelegramMessageText(message) {
  return getNullableString(message.text) || getNullableString(message.caption);
}

function getTelegramSentAt(message) {
  const date = getSafeInteger(message.date);

  if (!date) {
    return null;
  }

  return new Date(date * 1000);
}

function normalizeTelegramUpdate(update) {
  if (!isRecord(update)) {
    return null;
  }

  const updateId = getSafeInteger(update.update_id);

  if (updateId === null) {
    return null;
  }

  const message = getTelegramMessage(update);

  if (!message) {
    return {
      updateId,
      ignoredReason: "unsupported_update_type",
    };
  }

  const messageId = getIdString(message.message_id);
  const chat = isRecord(message.chat) ? message.chat : null;
  const sender = isRecord(message.from) ? message.from : chat;
  const chatId = chat ? getIdString(chat.id) : null;
  const senderId = sender ? getIdString(sender.id) : null;

  if (!messageId || !chat || !chatId || !sender || !senderId) {
    return {
      updateId,
      ignoredReason: "invalid_message_payload",
    };
  }

  const sentAt = getTelegramSentAt(message) || new Date();
  const contactDisplayName =
    buildPersonDisplayName(sender) || buildChatDisplayName(chat);
  const conversationTitle =
    buildChatDisplayName(chat) || contactDisplayName || `Telegram chat ${chatId}`;

  return {
    updateId,
    contact: {
      externalContactId: senderId,
      displayName: contactDisplayName,
      username: getNullableString(sender.username),
      firstName: getNullableString(sender.first_name),
      lastName: getNullableString(sender.last_name),
      languageCode: getNullableString(sender.language_code),
      profile: {
        isBot: Boolean(sender.is_bot),
        telegramUserId: senderId,
      },
    },
    conversation: {
      externalConversationId: chatId,
      conversationType: getNullableString(chat.type) || "unknown",
      title: conversationTitle,
      metadata: {
        telegramChatId: chatId,
        username: getNullableString(chat.username),
      },
    },
    message: {
      externalMessageId: messageId,
      messageType: getTelegramMessageType(message),
      text: getTelegramMessageText(message),
      payload: message,
      sentAt,
    },
  };
}

module.exports = {
  normalizeTelegramUpdate,
};
