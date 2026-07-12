const { query } = require("../config/db");

function mapTable(row) {
  return {
    id: row.id,
    accountId: row.account_id,
    workspaceId: row.workspace_id,
    name: row.name,
    sourceFileName: row.source_file_name,
    sourceFileSize: Number(row.source_file_size || 0),
    sourceMimeType: row.source_mime_type,
    sheetName: row.sheet_name,
    importedAt: row.imported_at,
    updatedAt: row.updated_at,
    groupByColumnId: row.group_by_column_id,
    columns: row.columns || [],
    rows: row.rows || [],
    cloudinaryPublicId: row.cloudinary_public_id,
    cloudinaryUrl: row.cloudinary_url,
    cloudinaryResourceType: row.cloudinary_resource_type,
  };
}

function mapAsset(row) {
  return {
    publicId: row.cloudinary_public_id,
    url: row.cloudinary_url,
    resourceType: row.cloudinary_resource_type,
  };
}

async function listTables(accountId, workspaceId) {
  const result = await query(
    `
      SELECT *
      FROM knowledge_tables
      WHERE account_id = $1 AND workspace_id = $2
      ORDER BY created_at DESC
    `,
    [accountId, workspaceId],
  );

  return result.rows.map(mapTable);
}

async function getTable(accountId, workspaceId, tableId) {
  const result = await query(
    `
      SELECT *
      FROM knowledge_tables
      WHERE account_id = $1 AND workspace_id = $2 AND id = $3
      LIMIT 1
    `,
    [accountId, workspaceId, tableId],
  );

  return result.rows[0] ? mapTable(result.rows[0]) : null;
}

async function createTable({
  accountId,
  workspaceId,
  name,
  sourceFileName,
  sourceFileSize,
  sourceMimeType,
  sheetName,
  importedAt,
  groupByColumnId,
  columns,
  rows,
  cloudinary,
}) {
  const result = await query(
    `
      INSERT INTO knowledge_tables (
        account_id,
        workspace_id,
        name,
        source_file_name,
        source_file_size,
        source_mime_type,
        sheet_name,
        imported_at,
        group_by_column_id,
        columns,
        rows,
        cloudinary_public_id,
        cloudinary_url,
        cloudinary_resource_type
      )
      SELECT $1, w.id, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12, $13, $14
      FROM workspaces w
      WHERE w.account_id = $1 AND w.id = $2
      RETURNING *
    `,
    [
      accountId,
      workspaceId,
      name,
      sourceFileName,
      sourceFileSize,
      sourceMimeType,
      sheetName,
      importedAt,
      groupByColumnId,
      JSON.stringify(columns),
      JSON.stringify(rows),
      cloudinary?.publicId || null,
      cloudinary?.url || null,
      cloudinary?.resourceType || null,
    ],
  );

  return result.rows[0] ? mapTable(result.rows[0]) : null;
}

async function updateTable(accountId, workspaceId, tableId, table) {
  const result = await query(
    `
      UPDATE knowledge_tables
      SET
        name = $3,
        group_by_column_id = $4,
        columns = $5::jsonb,
        rows = $6::jsonb
      WHERE account_id = $1 AND workspace_id = $7 AND id = $2
      RETURNING *
    `,
    [
      accountId,
      tableId,
      table.name,
      table.groupByColumnId,
      JSON.stringify(table.columns),
      JSON.stringify(table.rows),
      workspaceId,
    ],
  );

  return result.rows[0] ? mapTable(result.rows[0]) : null;
}

async function deleteTable(accountId, workspaceId, tableId) {
  const result = await query(
    `
      DELETE FROM knowledge_tables
      WHERE account_id = $1 AND workspace_id = $2 AND id = $3
      RETURNING cloudinary_public_id, cloudinary_url, cloudinary_resource_type
    `,
    [accountId, workspaceId, tableId],
  );

  return result.rows[0] ? mapAsset(result.rows[0]) : null;
}

module.exports = {
  listTables,
  getTable,
  createTable,
  updateTable,
  deleteTable,
};
