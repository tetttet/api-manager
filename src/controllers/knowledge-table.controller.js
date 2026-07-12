const knowledgeTableModel = require("../models/knowledge-table.model");
const cloudinaryService = require("../services/cloudinary.service");
const { createHttpError } = require("../utils/http-error");

function parsePayload(req) {
  if (typeof req.body.payload === "string") {
    return JSON.parse(req.body.payload);
  }

  return req.body;
}

function normalizeTablePayload(payload, file = null) {
  const name = typeof payload.name === "string" ? payload.name.trim() : "";

  if (!name) {
    throw createHttpError(400, "Table name is required.");
  }

  if (!Array.isArray(payload.columns) || !Array.isArray(payload.rows)) {
    throw createHttpError(400, "Table columns and rows are required.");
  }

  return {
    name,
    sourceFileName: file?.originalname || payload.sourceFileName,
    sourceFileSize: file?.size || Number(payload.sourceFileSize || 0),
    sourceMimeType:
      file?.mimetype ||
      payload.sourceMimeType ||
      "application/octet-stream",
    sheetName: payload.sheetName || "Sheet 1",
    importedAt: payload.importedAt || new Date().toISOString(),
    groupByColumnId: payload.groupByColumnId || null,
    columns: payload.columns,
    rows: payload.rows,
  };
}

function getCloudinaryAsset(table) {
  return {
    publicId: table?.cloudinaryPublicId,
    url: table?.cloudinaryUrl,
    resourceType: table?.cloudinaryResourceType,
  };
}

async function listTables(req, res, next) {
  try {
    const tables = await knowledgeTableModel.listTables(
      req.accountId,
      req.workspaceId,
    );

    res.json({
      selectedTableId: tables[0]?.id || null,
      tables,
    });
  } catch (error) {
    next(error);
  }
}

async function createTable(req, res, next) {
  let uploadedAsset = null;

  try {
    if (!req.file) {
      throw createHttpError(400, "Table file upload is required.");
    }

    const payload = parsePayload(req);
    const tablePayload = normalizeTablePayload(payload, req.file);

    uploadedAsset = await cloudinaryService.uploadBuffer(req.file, "tables");

    const table = await knowledgeTableModel.createTable({
      accountId: req.accountId,
      workspaceId: req.workspaceId,
      ...tablePayload,
      cloudinary: uploadedAsset,
    });

    if (!table) {
      throw createHttpError(404, "Workspace not found.");
    }

    res.status(201).json({ table });
  } catch (error) {
    if (uploadedAsset) {
      await cloudinaryService.deleteAsset(uploadedAsset).catch(() => {});
    }

    next(error);
  }
}

async function updateTable(req, res, next) {
  try {
    const payload = parsePayload(req);
    const existingTable = await knowledgeTableModel.getTable(
      req.accountId,
      req.workspaceId,
      req.params.tableId,
    );

    if (!existingTable) {
      throw createHttpError(404, "Table not found.");
    }

    const tablePayload = normalizeTablePayload(
      {
        ...existingTable,
        ...payload,
        sourceFileName: existingTable.sourceFileName,
        sourceFileSize: existingTable.sourceFileSize,
        sourceMimeType: existingTable.sourceMimeType,
        sheetName: existingTable.sheetName,
        importedAt: existingTable.importedAt,
      },
      null,
    );
    const table = await knowledgeTableModel.updateTable(
      req.accountId,
      req.workspaceId,
      req.params.tableId,
      tablePayload,
    );

    res.json({ table });
  } catch (error) {
    next(error);
  }
}

async function deleteTable(req, res, next) {
  try {
    const existingTable = await knowledgeTableModel.getTable(
      req.accountId,
      req.workspaceId,
      req.params.tableId,
    );

    if (!existingTable) {
      throw createHttpError(404, "Table not found.");
    }

    await cloudinaryService.deleteAsset(getCloudinaryAsset(existingTable));
    await knowledgeTableModel.deleteTable(
      req.accountId,
      req.workspaceId,
      req.params.tableId,
    );

    res.status(204).send();
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listTables,
  createTable,
  updateTable,
  deleteTable,
};
