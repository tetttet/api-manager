const IORedis = require("ioredis");

const { env } = require("./env");

let queueConnection = null;

function createRedisConfigurationError() {
  return new Error("REDIS_URL is required for Telegram AI reply queue.");
}

function logRedisError(error) {
  console.error("Redis connection error:", error.message);
}

function createRedisConnection() {
  const redisUrl = env.redisUrl?.trim();

  if (!redisUrl) {
    throw createRedisConfigurationError();
  }

  const connection = new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
  });

  connection.on("error", logRedisError);

  return connection;
}

function getQueueRedisConnection() {
  if (!queueConnection) {
    queueConnection = createRedisConnection();
  }

  return queueConnection;
}

async function closeQueueRedisConnection() {
  if (!queueConnection) {
    return;
  }

  const connection = queueConnection;
  queueConnection = null;

  await connection.quit();
}

module.exports = {
  closeQueueRedisConnection,
  createRedisConnection,
  getQueueRedisConnection,
};
