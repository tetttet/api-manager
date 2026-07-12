const crypto = require("crypto");

function generateTelegramWebhookSecret() {
  return crypto.randomBytes(32).toString("base64url");
}

function hashTelegramWebhookSecret(secret) {
  return crypto.createHash("sha256").update(secret, "utf8").digest("hex");
}

function verifyTelegramWebhookSecret(secret, expectedHash) {
  if (!secret || !expectedHash) {
    return false;
  }

  const receivedHash = hashTelegramWebhookSecret(secret.trim());
  const receivedBuffer = Buffer.from(receivedHash, "hex");
  const expectedBuffer = Buffer.from(expectedHash, "hex");

  return (
    receivedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
  );
}

module.exports = {
  generateTelegramWebhookSecret,
  hashTelegramWebhookSecret,
  verifyTelegramWebhookSecret,
};
