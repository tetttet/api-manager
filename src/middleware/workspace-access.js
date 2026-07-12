const { getAccessibleWorkspace } = require("../services/workspace-access.service");
const { createHttpError } = require("../utils/http-error");
const { isValidWorkspaceId } = require("../validation/workspace");

async function requireWorkspace(req, res, next) {
  const workspaceId = req.get("x-ai-manager-workspace-id")?.trim();

  if (!workspaceId) {
    next(createHttpError(428, "Workspace id is required."));
    return;
  }

  if (!isValidWorkspaceId(workspaceId)) {
    next(createHttpError(400, "Invalid workspace id."));
    return;
  }

  if (!req.accountId) {
    next(createHttpError(401, "Authenticated account is required."));
    return;
  }

  try {
    const workspace = await getAccessibleWorkspace(req.accountId, workspaceId);

    if (!workspace) {
      next(createHttpError(403, "Workspace access denied."));
      return;
    }

    req.workspaceId = workspace.id;
    req.workspace = workspace;
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = { requireWorkspace };
