const { query } = require("../config/db");

function mapSource(row) {
  const data = row.data || {};
  const baseSource = {
    id: row.id,
    type: row.type,
    name: row.name,
    mode: row.mode,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (row.type === "website") {
    return {
      ...baseSource,
      url: data.url,
      domain: data.domain,
    };
  }

  if (row.type === "document") {
    return {
      ...baseSource,
      fileName: data.fileName,
      fileSize: Number(data.fileSize || 0),
      fileType: data.fileType,
      progress: Number(data.progress || 100),
      error: data.error,
      cloudinaryPublicId: row.cloudinary_public_id,
      cloudinaryUrl: row.cloudinary_url,
      cloudinaryResourceType: row.cloudinary_resource_type,
    };
  }

  if (row.type === "table") {
    return {
      ...baseSource,
      table: data.table,
    };
  }

  return {
    ...baseSource,
    content: data.content,
  };
}

function mapSourceForMutation(row) {
  const source = mapSource(row);

  return {
    ...source,
    data: row.data || {},
  };
}

function mapAsset(row) {
  return {
    publicId: row.cloudinary_public_id,
    url: row.cloudinary_url,
    resourceType: row.cloudinary_resource_type,
  };
}

async function listSourcesByKnowledgeBaseId(knowledgeBaseId) {
  const result = await query(
    `
      SELECT *
      FROM knowledge_sources
      WHERE knowledge_base_id = $1
      ORDER BY created_at DESC
    `,
    [knowledgeBaseId],
  );

  return result.rows.map(mapSource);
}

async function listSourcesByKnowledgeBaseIds(accountId, workspaceId, knowledgeBaseIds) {
  if (knowledgeBaseIds.length === 0) {
    return [];
  }

  const result = await query(
    `
      SELECT s.*
      FROM knowledge_sources s
      JOIN knowledge_bases kb ON kb.id = s.knowledge_base_id
      WHERE kb.account_id = $1
        AND kb.workspace_id = $2
        AND s.knowledge_base_id = ANY($3::uuid[])
      ORDER BY s.created_at DESC
    `,
    [accountId, workspaceId, knowledgeBaseIds],
  );

  return result.rows.map((row) => ({
    knowledgeBaseId: row.knowledge_base_id,
    source: mapSource(row),
  }));
}

async function getSource(accountId, workspaceId, knowledgeBaseId, sourceId) {
  const result = await query(
    `
      SELECT s.*
      FROM knowledge_sources s
      JOIN knowledge_bases kb ON kb.id = s.knowledge_base_id
      WHERE kb.account_id = $1
        AND kb.workspace_id = $2
        AND s.knowledge_base_id = $3
        AND s.id = $4
      LIMIT 1
    `,
    [accountId, workspaceId, knowledgeBaseId, sourceId],
  );

  return result.rows[0] ? mapSource(result.rows[0]) : null;
}

async function getSourceForMutation(
  accountId,
  workspaceId,
  knowledgeBaseId,
  sourceId,
) {
  const result = await query(
    `
      SELECT s.*
      FROM knowledge_sources s
      JOIN knowledge_bases kb ON kb.id = s.knowledge_base_id
      WHERE kb.account_id = $1
        AND kb.workspace_id = $2
        AND s.knowledge_base_id = $3
        AND s.id = $4
      LIMIT 1
    `,
    [accountId, workspaceId, knowledgeBaseId, sourceId],
  );

  return result.rows[0] ? mapSourceForMutation(result.rows[0]) : null;
}

async function listAssetsByKnowledgeBaseId(accountId, workspaceId, knowledgeBaseId) {
  const result = await query(
    `
      SELECT s.cloudinary_public_id, s.cloudinary_url, s.cloudinary_resource_type
      FROM knowledge_sources s
      JOIN knowledge_bases kb ON kb.id = s.knowledge_base_id
      WHERE kb.account_id = $1
        AND kb.workspace_id = $2
        AND s.knowledge_base_id = $3
        AND s.cloudinary_public_id IS NOT NULL
    `,
    [accountId, workspaceId, knowledgeBaseId],
  );

  return result.rows.map(mapAsset);
}

async function listAssetsBySourceIds(accountId, workspaceId, knowledgeBaseId, sourceIds) {
  if (sourceIds.length === 0) {
    return [];
  }

  const result = await query(
    `
      SELECT s.cloudinary_public_id, s.cloudinary_url, s.cloudinary_resource_type
      FROM knowledge_sources s
      JOIN knowledge_bases kb ON kb.id = s.knowledge_base_id
      WHERE kb.account_id = $1
        AND kb.workspace_id = $2
        AND s.knowledge_base_id = $3
        AND s.id = ANY($4::uuid[])
        AND s.cloudinary_public_id IS NOT NULL
    `,
    [accountId, workspaceId, knowledgeBaseId, sourceIds],
  );

  return result.rows.map(mapAsset);
}

async function createSource({
  accountId,
  workspaceId,
  knowledgeBaseId,
  type,
  name,
  mode,
  status,
  data,
  cloudinary,
}) {
  const result = await query(
    `
      INSERT INTO knowledge_sources (
        knowledge_base_id,
        type,
        name,
        mode,
        status,
        data,
        cloudinary_public_id,
        cloudinary_url,
        cloudinary_resource_type
      )
      SELECT kb.id, $2, $3, $4, $5, $6::jsonb, $7, $8, $9
      FROM knowledge_bases kb
      WHERE kb.id = $1 AND kb.workspace_id = $10 AND kb.account_id = $11
      RETURNING *
    `,
    [
      knowledgeBaseId,
      type,
      name,
      mode,
      status,
      JSON.stringify(data),
      cloudinary?.publicId || null,
      cloudinary?.url || null,
      cloudinary?.resourceType || null,
      workspaceId,
      accountId,
    ],
  );

  return result.rows[0] ? mapSource(result.rows[0]) : null;
}

async function updateSource({
  accountId,
  workspaceId,
  knowledgeBaseId,
  sourceId,
  name,
  mode,
  status,
  data,
  cloudinary,
}) {
  const result = await query(
    `
      UPDATE knowledge_sources
      SET
        name = $3,
        mode = $4,
        status = $5,
        data = $6::jsonb,
        cloudinary_public_id = $7,
        cloudinary_url = $8,
        cloudinary_resource_type = $9
      WHERE knowledge_base_id = $1 AND id = $2
        AND EXISTS (
          SELECT 1
            FROM knowledge_bases kb
          WHERE kb.id = knowledge_sources.knowledge_base_id
            AND kb.workspace_id = $10
            AND kb.account_id = $11
        )
      RETURNING *
    `,
    [
      knowledgeBaseId,
      sourceId,
      name,
      mode,
      status,
      JSON.stringify(data),
      cloudinary?.publicId || null,
      cloudinary?.url || null,
      cloudinary?.resourceType || null,
      workspaceId,
      accountId,
    ],
  );

  return result.rows[0] ? mapSource(result.rows[0]) : null;
}

async function deleteSource(accountId, workspaceId, knowledgeBaseId, sourceId) {
  const result = await query(
    `
      DELETE FROM knowledge_sources
      WHERE knowledge_base_id = $1
        AND id = $2
        AND EXISTS (
          SELECT 1
          FROM knowledge_bases kb
          WHERE kb.id = knowledge_sources.knowledge_base_id
            AND kb.workspace_id = $3
            AND kb.account_id = $4
        )
      RETURNING id
    `,
    [knowledgeBaseId, sourceId, workspaceId, accountId],
  );

  return result.rowCount > 0;
}

async function deleteSources(accountId, workspaceId, knowledgeBaseId, sourceIds) {
  if (sourceIds.length === 0) {
    return 0;
  }

  const result = await query(
    `
      DELETE FROM knowledge_sources
      WHERE knowledge_base_id = $1
        AND id = ANY($2::uuid[])
        AND EXISTS (
          SELECT 1
          FROM knowledge_bases kb
          WHERE kb.id = knowledge_sources.knowledge_base_id
            AND kb.workspace_id = $3
            AND kb.account_id = $4
        )
    `,
    [knowledgeBaseId, sourceIds, workspaceId, accountId],
  );

  return result.rowCount;
}

module.exports = {
  listSourcesByKnowledgeBaseId,
  listSourcesByKnowledgeBaseIds,
  getSource,
  getSourceForMutation,
  listAssetsByKnowledgeBaseId,
  listAssetsBySourceIds,
  createSource,
  updateSource,
  deleteSource,
  deleteSources,
};
