const knowledgeBaseModel = require("../models/knowledge-base.model");
const knowledgeSourceModel = require("../models/knowledge-source.model");
const cloudinaryService = require("../services/cloudinary.service");
const {
  extractKnowledgeDocument,
} = require("../services/document-extraction.service");
const { createHttpError } = require("../utils/http-error");

const sourceTypes = new Set(["website", "document", "table", "text"]);
const sourceModes = new Set(["extra high", "high", "medium", "low"]);

function parsePayload(req) {
  if (typeof req.body.payload === "string") {
    return JSON.parse(req.body.payload);
  }

  return req.body;
}

function getString(value, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

function getCloudinaryAsset(source) {
  return {
    publicId: source?.cloudinaryPublicId,
    url: source?.cloudinaryUrl,
    resourceType: source?.cloudinaryResourceType,
  };
}

function getDocumentExtractionError(extraction) {
  if (!extraction || extraction.metadata?.status === "extracted") {
    return undefined;
  }

  if (getString(extraction.text)) {
    return undefined;
  }

  return (
    extraction.metadata?.error ||
    "No readable text was extracted from this file."
  );
}

async function normalizeSourcePayload(payload, file, existingSource = null) {
  const type = getString(payload.type);

  if (!sourceTypes.has(type)) {
    throw createHttpError(400, "Unsupported source type.");
  }

  if (existingSource && existingSource.type !== type) {
    throw createHttpError(400, "Source type cannot be changed.");
  }

  const name = getString(payload.name);
  const mode = sourceModes.has(payload.mode) ? payload.mode : "medium";

  if (!name) {
    throw createHttpError(400, "Source name is required.");
  }

  if (type === "website") {
    const url = getString(payload.url);
    const domain = getString(payload.domain);

    if (!url || !domain) {
      throw createHttpError(400, "Website URL and domain are required.");
    }

    return {
      type,
      name,
      mode,
      status: "ready",
      data: { url, domain },
    };
  }

  if (type === "document") {
    const fileName = file?.originalname || getString(payload.fileName);
    const fileSize =
      typeof payload.fileSize === "number"
        ? payload.fileSize
        : Number(payload.fileSize || file?.size || 0);
    const fileType =
      file?.mimetype ||
      getString(payload.fileType, "application/octet-stream");

    if (!fileName) {
      throw createHttpError(400, "Document file is required.");
    }

    const extraction = file
      ? await extractKnowledgeDocument(file)
      : {
          text: getString(existingSource?.data?.extractedText),
          metadata: existingSource?.data?.extraction || null,
        };
    const hasExtractionState = Boolean(
      file ||
        existingSource?.data?.extraction ||
        getString(existingSource?.data?.extractedText),
    );
    const extractionError = hasExtractionState
      ? getDocumentExtractionError(extraction)
      : existingSource?.data?.error;

    return {
      type,
      name,
      mode,
      status: hasExtractionState
        ? extractionError
          ? "failed"
          : "ready"
        : existingSource?.status || "ready",
      data: {
        fileName,
        fileSize,
        fileType,
        progress: 100,
        extractedText: extraction.text || "",
        extraction: extraction.metadata || null,
        error: extractionError,
      },
    };
  }

  if (type === "table") {
    if (!payload.table || !Array.isArray(payload.table.columns)) {
      throw createHttpError(400, "Table data is required.");
    }

    return {
      type,
      name,
      mode,
      status: "ready",
      data: { table: payload.table },
    };
  }

  const content = typeof payload.content === "string" ? payload.content : "";

  if (!content.trim()) {
    throw createHttpError(400, "Text content is required.");
  }

  return {
    type,
    name,
    mode,
    status: "ready",
    data: { content },
  };
}

function handleUniqueSourceError(error) {
  if (error.code === "23505") {
    throw createHttpError(
      409,
      "Only one source of each type is allowed. Delete the existing source first.",
    );
  }

  throw error;
}

async function getGeneralState(req, res, next) {
  try {
    const accountId = req.accountId;
    const workspaceId = req.workspaceId;
    const knowledgeBases = await knowledgeBaseModel.listKnowledgeBases(
      accountId,
      workspaceId,
    );
    const knowledgeBaseIds = knowledgeBases.map((knowledgeBase) => knowledgeBase.id);
    const sourceEntries =
      await knowledgeSourceModel.listSourcesByKnowledgeBaseIds(
        accountId,
        workspaceId,
        knowledgeBaseIds,
      );
    const sourcesByKnowledgeBaseId = Object.fromEntries(
      knowledgeBaseIds.map((knowledgeBaseId) => [knowledgeBaseId, []]),
    );

    sourceEntries.forEach(({ knowledgeBaseId, source }) => {
      sourcesByKnowledgeBaseId[knowledgeBaseId].push(source);
    });

    res.json({
      knowledgeBases,
      selectedKnowledgeBase: knowledgeBases[0]?.id || null,
      sourcesByKnowledgeBaseId,
    });
  } catch (error) {
    next(error);
  }
}

async function createKnowledgeBase(req, res, next) {
  try {
    const name = getString(req.body.name);

    if (!name) {
      throw createHttpError(400, "Knowledge base name is required.");
    }

    const knowledgeBase = await knowledgeBaseModel.createKnowledgeBase({
      accountId: req.accountId,
      workspaceId: req.workspaceId,
      name,
    });

    if (!knowledgeBase) {
      throw createHttpError(404, "Workspace not found.");
    }

    res.status(201).json({ knowledgeBase });
  } catch (error) {
    next(error);
  }
}

async function updateKnowledgeBase(req, res, next) {
  try {
    const name = getString(req.body.name);

    if (!name) {
      throw createHttpError(400, "Knowledge base name is required.");
    }

    const knowledgeBase = await knowledgeBaseModel.updateKnowledgeBase(
      req.accountId,
      req.workspaceId,
      req.params.knowledgeBaseId,
      { name },
    );

    if (!knowledgeBase) {
      throw createHttpError(404, "Knowledge base not found.");
    }

    res.json({ knowledgeBase });
  } catch (error) {
    next(error);
  }
}

async function deleteKnowledgeBase(req, res, next) {
  try {
    const knowledgeBaseId = req.params.knowledgeBaseId;
    const assets =
      await knowledgeSourceModel.listAssetsByKnowledgeBaseId(
        req.accountId,
        req.workspaceId,
        knowledgeBaseId,
      );

    await cloudinaryService.deleteAssets(assets);

    const deleted = await knowledgeBaseModel.deleteKnowledgeBase(
      req.accountId,
      req.workspaceId,
      knowledgeBaseId,
    );

    if (!deleted) {
      throw createHttpError(404, "Knowledge base not found.");
    }

    res.status(204).send();
  } catch (error) {
    next(error);
  }
}

async function createSource(req, res, next) {
  let uploadedAsset = null;

  try {
    const payload = parsePayload(req);
    const sourcePayload = await normalizeSourcePayload(payload, req.file);

    if (sourcePayload.type === "document") {
      if (!req.file) {
        throw createHttpError(400, "Document upload is required.");
      }

      uploadedAsset = await cloudinaryService.uploadBuffer(
        req.file,
        "general/documents",
      );
    }

    const source = await knowledgeSourceModel
      .createSource({
        accountId: req.accountId,
        workspaceId: req.workspaceId,
        knowledgeBaseId: req.params.knowledgeBaseId,
        ...sourcePayload,
        cloudinary: uploadedAsset,
      })
      .catch(handleUniqueSourceError);

    if (!source) {
      throw createHttpError(404, "Knowledge base not found.");
    }

    res.status(201).json({ source });
  } catch (error) {
    if (uploadedAsset) {
      await cloudinaryService.deleteAsset(uploadedAsset).catch(() => {});
    }

    next(error);
  }
}

async function updateSource(req, res, next) {
  let uploadedAsset = null;

  try {
    const knowledgeBaseId = req.params.knowledgeBaseId;
    const sourceId = req.params.sourceId;
    const existingSource = await knowledgeSourceModel.getSourceForMutation(
      req.accountId,
      req.workspaceId,
      knowledgeBaseId,
      sourceId,
    );

    if (!existingSource) {
      throw createHttpError(404, "Source not found.");
    }

    const payload = parsePayload(req);
    const sourcePayload = await normalizeSourcePayload(
      payload,
      req.file,
      existingSource,
    );
    const previousAsset = getCloudinaryAsset(existingSource);
    let nextAsset = previousAsset.publicId ? previousAsset : null;

    if (sourcePayload.type === "document" && req.file) {
      uploadedAsset = await cloudinaryService.uploadBuffer(
        req.file,
        "general/documents",
      );
      nextAsset = uploadedAsset;
    }

    const source = await knowledgeSourceModel
      .updateSource({
        knowledgeBaseId,
        accountId: req.accountId,
        workspaceId: req.workspaceId,
        sourceId,
        ...sourcePayload,
        cloudinary: nextAsset,
      })
      .catch(handleUniqueSourceError);

    if (!source) {
      throw createHttpError(404, "Source not found.");
    }

    if (uploadedAsset && previousAsset.publicId) {
      await cloudinaryService.deleteAsset(previousAsset);
    }

    res.json({ source });
  } catch (error) {
    if (uploadedAsset) {
      await cloudinaryService.deleteAsset(uploadedAsset).catch(() => {});
    }

    next(error);
  }
}

async function deleteSource(req, res, next) {
  try {
    const knowledgeBaseId = req.params.knowledgeBaseId;
    const sourceId = req.params.sourceId;
    const assets = await knowledgeSourceModel.listAssetsBySourceIds(
      req.accountId,
      req.workspaceId,
      knowledgeBaseId,
      [sourceId],
    );

    await cloudinaryService.deleteAssets(assets);

    const deleted = await knowledgeSourceModel.deleteSource(
      req.accountId,
      req.workspaceId,
      knowledgeBaseId,
      sourceId,
    );

    if (!deleted) {
      throw createHttpError(404, "Source not found.");
    }

    res.status(204).send();
  } catch (error) {
    next(error);
  }
}

async function deleteSources(req, res, next) {
  try {
    const knowledgeBaseId = req.params.knowledgeBaseId;
    const sourceIds = Array.isArray(req.body.ids) ? req.body.ids : [];

    if (sourceIds.length === 0) {
      throw createHttpError(400, "Source ids are required.");
    }

    const assets = await knowledgeSourceModel.listAssetsBySourceIds(
      req.accountId,
      req.workspaceId,
      knowledgeBaseId,
      sourceIds,
    );

    await cloudinaryService.deleteAssets(assets);
    await knowledgeSourceModel.deleteSources(
      req.accountId,
      req.workspaceId,
      knowledgeBaseId,
      sourceIds,
    );

    res.status(204).send();
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getGeneralState,
  createKnowledgeBase,
  updateKnowledgeBase,
  deleteKnowledgeBase,
  createSource,
  updateSource,
  deleteSource,
  deleteSources,
};
