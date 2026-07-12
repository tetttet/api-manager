const workspaceModel = require("../models/workspace.model");
const { createHttpError } = require("../utils/http-error");

const businessTypes = new Set(["individual", "company"]);
const sourceValues = new Set([
  "google",
  "linkedin",
  "youtube",
  "friend",
  "community",
  "ads",
  "event",
  "marketplace",
  "social",
  "agency",
  "other",
  "legacy_import",
]);

const profileArrayFields = new Set([
  "goals",
  "useCases",
  "channels",
  "currentTools",
  "dataTypes",
  "painPoints",
]);

const profileStringFields = new Set([
  "role",
  "teamSize",
  "dataVolume",
  "launchTimeline",
  "successMetric",
  "sourceDetail",
  "notes",
]);

function getString(value, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

function normalizeProfile(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const profile = {};

  profileArrayFields.forEach((field) => {
    const fieldValue = value[field];

    if (Array.isArray(fieldValue)) {
      profile[field] = fieldValue
        .filter((item) => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 20);
    }
  });

  profileStringFields.forEach((field) => {
    const fieldValue = getString(value[field]);

    if (fieldValue) {
      profile[field] = fieldValue.slice(0, 1000);
    }
  });

  return profile;
}

function normalizeWorkspacePayload(payload) {
  const name = getString(payload.name);
  const businessType = getString(payload.businessType, "individual");
  const source = getString(payload.source, "other");

  if (name.length < 2) {
    throw createHttpError(400, "Workspace name is required.");
  }

  if (!businessTypes.has(businessType)) {
    throw createHttpError(400, "Unsupported workspace type.");
  }

  if (!sourceValues.has(source)) {
    throw createHttpError(400, "Unsupported discovery source.");
  }

  return {
    name: name.slice(0, 120),
    businessType,
    source,
    profile: normalizeProfile(payload.profile),
  };
}

async function listWorkspaces(req, res, next) {
  try {
    const workspaces = await workspaceModel.listWorkspaces(req.accountId);

    res.json({
      workspaces,
      selectedWorkspaceId: workspaces[0]?.id || null,
    });
  } catch (error) {
    next(error);
  }
}

async function getWorkspace(req, res, next) {
  try {
    const workspace = await workspaceModel.getWorkspace(
      req.accountId,
      req.params.workspaceId,
    );

    if (!workspace) {
      throw createHttpError(404, "Workspace not found.");
    }

    res.json({ workspace });
  } catch (error) {
    next(error);
  }
}

async function createWorkspace(req, res, next) {
  try {
    const workspace = await workspaceModel.createWorkspace({
      accountId: req.accountId,
      ...normalizeWorkspacePayload(req.body),
    });

    res.status(201).json({ workspace });
  } catch (error) {
    next(error);
  }
}

async function updateWorkspace(req, res, next) {
  try {
    const workspace = await workspaceModel.updateWorkspace(
      req.accountId,
      req.params.workspaceId,
      normalizeWorkspacePayload(req.body),
    );

    if (!workspace) {
      throw createHttpError(404, "Workspace not found.");
    }

    res.json({ workspace });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listWorkspaces,
  getWorkspace,
  createWorkspace,
  updateWorkspace,
};
