const telegramWebhookModel = require("../models/telegram-webhook.model");
const {
  enqueueTelegramAiReplyJob,
} = require("../queues/telegram-ai.queue");
const { normalizeTelegramUpdate } = require("../services/telegram-update-normalizer.service");
const { verifyTelegramWebhookSecret } = require("../services/telegram-webhook-secret.service");
const { createHttpError } = require("../utils/http-error");

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getTelegramSecretHeader(req) {
  return req.get("x-telegram-bot-api-secret-token")?.trim() || "";
}

async function receiveTelegramUpdate(req, res, next) {
  try {
    const integrationId = req.params.integrationId?.trim();

    if (!uuidPattern.test(integrationId)) {
      throw createHttpError(404, "Telegram webhook not found.");
    }

    const integration =
      await telegramWebhookModel.getTelegramWebhookIntegration(integrationId);

    if (!integration || !integration.webhookSecretTokenHash) {
      throw createHttpError(404, "Telegram webhook not found.");
    }

    if (
      !verifyTelegramWebhookSecret(
        getTelegramSecretHeader(req),
        integration.webhookSecretTokenHash,
      )
    ) {
      throw createHttpError(401, "Invalid Telegram webhook secret.");
    }

    const normalizedUpdate = normalizeTelegramUpdate(req.body);

    if (!normalizedUpdate) {
      throw createHttpError(400, "Invalid Telegram update payload.");
    }

    const result = await telegramWebhookModel.saveTelegramUpdate({
      integration,
      normalizedUpdate,
      rawUpdate: req.body,
    });
    let replyQueued = false;

    if (result.messageId && result.conversationId) {
      await enqueueTelegramAiReplyJob({
        integrationId: integration.id,
        accountId: integration.accountId,
        workspaceId: integration.workspaceId,
        agentId: integration.agentId,
        telegramUpdateId: normalizedUpdate.updateId,
        updateRowId: result.updateRowId,
        contactId: result.contactId,
        conversationId: result.conversationId,
        inboundMessageId: result.messageId,
      });
      replyQueued = true;
    }

    res.json({
      ok: true,
      duplicate: result.duplicate,
      status: result.status,
      messageCreated: result.messageCreated,
      replyQueued,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  receiveTelegramUpdate,
};
