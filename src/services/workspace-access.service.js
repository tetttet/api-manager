const workspaceModel = require("../models/workspace.model");

async function getAccessibleWorkspace(accountId, workspaceId) {
  return workspaceModel.getWorkspace(accountId, workspaceId);
}

module.exports = { getAccessibleWorkspace };
