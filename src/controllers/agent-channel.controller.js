const agentChannelModel = require("../models/agent-channel-integration.model");
const { env } = require("../config/env");
const {
  decryptSecret,
  encryptSecret,
} = require("../services/channel-encryption.service");
const {
  deleteTelegramWebhook,
  setTelegramWebhook,
  verifyTelegramBotToken,
} = require("../services/telegram-api.service");
const {
  generateTelegramWebhookSecret,
  hashTelegramWebhookSecret,
} = require("../services/telegram-webhook-secret.service");
const { createHttpError } = require("../utils/http-error");

function getString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function getPublicApiUrl() {
  const publicApiUrl = getString(env.publicApiUrl).replace(/\/+$/, "");

  if (!publicApiUrl) {
    throw createHttpError(
      500,
      "PUBLIC_API_URL is required for Telegram webhook.",
    );
  }

  try {
    return new URL(publicApiUrl).toString().replace(/\/+$/, "");
  } catch {
    throw createHttpError(500, "PUBLIC_API_URL must be a valid URL.");
  }
}

function buildTelegramWebhookUrl(integrationId) {
  return `${getPublicApiUrl()}/api/webhooks/telegram/${integrationId}`;
}

function getSafeWebhookErrorMessage(error) {
  return error instanceof Error
    ? error.message
    : "Telegram webhook registration failed.";
}

async function listAgentChannels(req, res, next) {
  try {
    const channels = await agentChannelModel.listAgentChannelIntegrations(
      req.accountId,
      req.workspaceId,
      req.params.agentId,
    );

    if (channels === null) {
      throw createHttpError(404, "Bot not found.");
    }

    res.json({ channels });
  } catch (error) {
    next(error);
  }
}

async function connectTelegramChannel(req, res, next) {
  try {
    const botToken = getString(req.body.botToken);

    if (!botToken) {
      throw createHttpError(400, "Telegram bot token is required.");
    }

    const telegramBot = await verifyTelegramBotToken(botToken);
    const encryptedToken = encryptSecret(botToken);
    const integration = await agentChannelModel.upsertTelegramIntegration({
      accountId: req.accountId,
      workspaceId: req.workspaceId,
      agentId: req.params.agentId,
      encryptedToken,
      telegramBot,
    });

    if (!integration) {
      throw createHttpError(404, "Bot not found.");
    }

    const webhookSecret = generateTelegramWebhookSecret();
    const webhookUrl = buildTelegramWebhookUrl(integration.id);

    const preparedIntegration =
      await agentChannelModel.prepareTelegramWebhookRegistration({
        accountId: req.accountId,
        workspaceId: req.workspaceId,
        agentId: req.params.agentId,
        integrationId: integration.id,
        webhookUrl,
        webhookSecretTokenHash: hashTelegramWebhookSecret(webhookSecret),
      });

    if (!preparedIntegration) {
      throw createHttpError(
        500,
        "Telegram webhook registration was not prepared.",
      );
    }

    let channel;

    try {
      await setTelegramWebhook(botToken, {
        url: webhookUrl,
        secretToken: webhookSecret,
      });
      channel = await agentChannelModel.markTelegramWebhookRegistered(
        integration.id,
      );
    } catch (error) {
      await agentChannelModel.markTelegramWebhookFailed(
        integration.id,
        getSafeWebhookErrorMessage(error),
      );
      throw error;
    }

    if (!channel) {
      throw createHttpError(500, "Telegram webhook registration was not saved.");
    }

    res.json({ channel });
  } catch (error) {
    next(error);
  }
}

async function disconnectTelegramChannel(req, res, next) {
  try {
    const integration = await agentChannelModel.getAgentTelegramIntegration(
      req.accountId,
      req.workspaceId,
      req.params.agentId,
    );

    if (integration) {
      try {
        const botToken = decryptSecret(integration.encryptedToken);

        await deleteTelegramWebhook(botToken);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown Telegram API error.";

        console.warn(
          `Unable to remove Telegram webhook for integration ${integration.id}: ${message}`,
        );
      }
    }

    const deleted = await agentChannelModel.deleteAgentChannelIntegration(
      req.accountId,
      req.workspaceId,
      req.params.agentId,
      "telegram",
    );

    if (deleted === null) {
      throw createHttpError(404, "Bot not found.");
    }

    res.status(204).send();
  } catch (error) {
    next(error);
  }
}

module.exports = {
  connectTelegramChannel,
  disconnectTelegramChannel,
  listAgentChannels,
};
