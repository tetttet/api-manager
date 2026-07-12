const { getCloudinary } = require("../config/cloudinary");
const { env } = require("../config/env");

function normalizeFolder(folder) {
  return folder.replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}

function uploadBuffer(file, subfolder) {
  if (!file?.buffer) {
    return Promise.resolve(null);
  }

  const cloudinary = getCloudinary();
  const folder = normalizeFolder(`${env.cloudinary.folder}/${subfolder}`);

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: "auto",
        use_filename: true,
        unique_filename: true,
        overwrite: false,
      },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }

        resolve({
          publicId: result.public_id,
          url: result.secure_url,
          resourceType: result.resource_type,
        });
      },
    );

    stream.end(file.buffer);
  });
}

async function deleteAsset(asset) {
  if (!asset?.publicId) {
    return;
  }

  const cloudinary = getCloudinary();

  await cloudinary.uploader.destroy(asset.publicId, {
    resource_type: asset.resourceType || "raw",
    invalidate: true,
  });
}

async function deleteAssets(assets) {
  await Promise.all(
    assets
      .filter((asset) => asset?.publicId)
      .map((asset) => deleteAsset(asset)),
  );
}

module.exports = {
  uploadBuffer,
  deleteAsset,
  deleteAssets,
};
