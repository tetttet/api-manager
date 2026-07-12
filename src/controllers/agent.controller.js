const agentModel = require("../models/agent.model");
const { createHttpError } = require("../utils/http-error");

const allowedChannels = new Set(["telegram"]);
const allowedChannelFields = {
  telegram: new Set(),
};

function getString(value, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function normalizeStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item) => typeof item === "string");
}

function normalizeChannelArray(value) {
  return normalizeStringArray(value).filter((channelId) =>
    allowedChannels.has(channelId),
  );
}

function normalizePosition(value) {
  if (!isRecord(value) || !isFiniteNumber(value.x) || !isFiniteNumber(value.y)) {
    return null;
  }

  return {
    x: value.x,
    y: value.y,
  };
}

function normalizePositionRecord(value) {
  if (!isRecord(value)) {
    return {};
  }

  return Object.entries(value).reduce((positions, [key, position]) => {
    if (typeof key !== "string") {
      return positions;
    }

    const normalizedPosition = normalizePosition(position);

    if (normalizedPosition) {
      positions[key] = normalizedPosition;
    }

    return positions;
  }, {});
}

function normalizeChannelPositionRecord(value) {
  if (!isRecord(value)) {
    return {};
  }

  return Object.entries(value).reduce((positions, [channelId, position]) => {
    if (!allowedChannels.has(channelId)) {
      return positions;
    }

    const normalizedPosition = normalizePosition(position);

    if (normalizedPosition) {
      positions[channelId] = normalizedPosition;
    }

    return positions;
  }, {});
}

function normalizeStringRecord(value, allowedKeys = null) {
  if (!isRecord(value)) {
    return {};
  }

  return Object.entries(value).reduce((fields, [key, fieldValue]) => {
    if (
      typeof key === "string" &&
      typeof fieldValue === "string" &&
      (!allowedKeys || allowedKeys.has(key))
    ) {
      fields[key] = fieldValue;
    }

    return fields;
  }, {});
}

function normalizeBooleanRecord(value) {
  if (!isRecord(value)) {
    return {};
  }

  return Object.entries(value).reduce((events, [key, eventValue]) => {
    if (typeof key === "string" && typeof eventValue === "boolean") {
      events[key] = eventValue;
    }

    return events;
  }, {});
}

function normalizeChannelApiSettings(value) {
  if (!isRecord(value)) {
    return {};
  }

  return Object.entries(value).reduce((settings, [channelId, channelValue]) => {
    if (!allowedChannels.has(channelId) || !isRecord(channelValue)) {
      return settings;
    }

    settings[channelId] = {
      fields: normalizeStringRecord(
        channelValue.fields,
        allowedChannelFields[channelId] ?? null,
      ),
      enabledEvents: normalizeBooleanRecord(channelValue.enabledEvents),
    };

    return settings;
  }, {});
}

function normalizeConnectionState(value) {
  const state = isRecord(value) ? value : {};
  const placedChannelIds = normalizeChannelArray(state.placedChannelIds);

  return {
    connectedSourceIds: normalizeStringArray(state.connectedSourceIds),
    connectedChannelIds: normalizeChannelArray(state.connectedChannelIds).filter(
      (channelId) => placedChannelIds.includes(channelId),
    ),
    placedSourceIds: normalizeStringArray(state.placedSourceIds),
    placedChannelIds,
    nodePositions: normalizePositionRecord(state.nodePositions),
    agentNodePosition: normalizePosition(state.agentNodePosition) || undefined,
    channelNodePositions: normalizeChannelPositionRecord(
      state.channelNodePositions,
    ),
    channelApiSettings: normalizeChannelApiSettings(state.channelApiSettings),
  };
}

function normalizeAgentPayload(payload) {
  const name = getString(payload.name);

  if (!name) {
    throw createHttpError(400, "Bot name is required.");
  }

  return {
    name,
    description:
      getString(payload.description, "Custom assistant") || "Custom assistant",
  };
}

async function listAgents(req, res, next) {
  try {
    const agents = await agentModel.listAgents(req.accountId, req.workspaceId);

    res.json({ agents });
  } catch (error) {
    next(error);
  }
}

async function createAgent(req, res, next) {
  try {
    const agentPayload = normalizeAgentPayload(req.body);
    const agent = await agentModel.createAgent({
      accountId: req.accountId,
      workspaceId: req.workspaceId,
      ...agentPayload,
    });

    if (!agent) {
      throw createHttpError(404, "Workspace not found.");
    }

    res.status(201).json({ agent });
  } catch (error) {
    next(error);
  }
}

async function updateAgent(req, res, next) {
  try {
    const agentPayload = normalizeAgentPayload(req.body);
    const agent = await agentModel.updateAgent(
      req.accountId,
      req.workspaceId,
      req.params.agentId,
      agentPayload,
    );

    if (!agent) {
      throw createHttpError(404, "Bot not found.");
    }

    res.json({ agent });
  } catch (error) {
    next(error);
  }
}

async function deleteAgent(req, res, next) {
  try {
    const deleted = await agentModel.deleteAgent(
      req.accountId,
      req.workspaceId,
      req.params.agentId,
    );

    if (!deleted) {
      throw createHttpError(404, "Bot not found.");
    }

    res.status(204).send();
  } catch (error) {
    next(error);
  }
}

async function getConnectionState(req, res, next) {
  try {
    const state = await agentModel.getConnectionState(
      req.accountId,
      req.workspaceId,
      req.params.agentId,
    );

    if (state === null) {
      throw createHttpError(404, "Bot not found.");
    }

    res.json({ state: normalizeConnectionState(state) });
  } catch (error) {
    next(error);
  }
}

async function saveConnectionState(req, res, next) {
  try {
    const state = normalizeConnectionState(req.body.state);
    const savedState = await agentModel.upsertConnectionState(
      req.accountId,
      req.workspaceId,
      req.params.agentId,
      state,
    );

    if (savedState === null) {
      throw createHttpError(404, "Bot not found.");
    }

    res.json({ state: normalizeConnectionState(savedState) });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listAgents,
  createAgent,
  updateAgent,
  deleteAgent,
  getConnectionState,
  saveConnectionState,
};
