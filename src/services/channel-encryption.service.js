const crypto = require("crypto");

const { env } = require("../config/env");

const algorithm = "aes-256-gcm";
const ivLength = 12;
const authTagLength = 16;
const requiredKeyLength = 32;

let encryptionKey = null;

function createConfigurationError() {
  return new Error(
    'CHANNEL_ENCRYPTION_KEY must be a base64-encoded 32-byte key. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"',
  );
}

function readEncryptionKey() {
  const rawKey = env.channelEncryptionKey?.trim();

  if (!rawKey) {
    throw createConfigurationError();
  }

  const decodedKey = Buffer.from(rawKey, "base64");
  const normalizedRawKey = rawKey.replace(/=+$/, "");
  const normalizedDecodedKey = decodedKey.toString("base64").replace(/=+$/, "");

  if (
    decodedKey.length !== requiredKeyLength ||
    normalizedDecodedKey !== normalizedRawKey
  ) {
    throw createConfigurationError();
  }

  return decodedKey;
}

function getEncryptionKey() {
  if (!encryptionKey) {
    encryptionKey = readEncryptionKey();
  }

  return encryptionKey;
}

function encryptSecret(secret) {
  if (typeof secret !== "string" || secret.length === 0) {
    throw new Error("Secret value is required for encryption.");
  }

  const iv = crypto.randomBytes(ivLength);
  const cipher = crypto.createCipheriv(algorithm, getEncryptionKey(), iv, {
    authTagLength,
  });
  const ciphertext = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
  };
}

function decryptSecret({ ciphertext, iv, authTag }) {
  try {
    const decipher = crypto.createDecipheriv(
      algorithm,
      getEncryptionKey(),
      Buffer.from(iv, "base64"),
      {
        authTagLength,
      },
    );

    decipher.setAuthTag(Buffer.from(authTag, "base64"));

    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error("Unable to decrypt channel secret.");
  }
}

getEncryptionKey();

module.exports = {
  decryptSecret,
  encryptSecret,
};
