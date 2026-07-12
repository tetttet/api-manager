require("dotenv").config({ quiet: true });

function readEnv(name, fallback = "") {
  return process.env[name] || fallback;
}

function readPositiveIntegerEnv(name, fallback) {
  const value = Number(readEnv(name, String(fallback)));

  return Number.isInteger(value) && value > 0 ? value : fallback;
}

const env = {
  port: Number(readEnv("PORT", "8080")),
  host: readEnv("HOST", "127.0.0.1"),
  databaseUrl: readEnv("DATABASE_URL"),
  publicApiUrl: readEnv("PUBLIC_API_URL"),
  corsOrigin: readEnv("CORS_ORIGIN", "http://localhost:3000"),
  channelEncryptionKey: readEnv("CHANNEL_ENCRYPTION_KEY"),
  redisUrl: readEnv("REDIS_URL"),
  clerk: {
    secretKey: readEnv("CLERK_SECRET_KEY"),
    publishableKey:
      readEnv("CLERK_PUBLISHABLE_KEY") ||
      readEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"),
  },
  cloudinary: {
    cloudName: readEnv("CLOUDINARY_CLOUD_NAME"),
    apiKey: readEnv("CLOUDINARY_API_KEY"),
    apiSecret: readEnv("CLOUDINARY_API_SECRET"),
    folder: readEnv("CLOUDINARY_FOLDER", "ai-manager/knowledge-base"),
  },
  groq: {
    apiKey: readEnv("GROQ_API_KEY"),
    model: readEnv("GROQ_MODEL", "llama-3.3-70b-versatile"),
  },
  ai: {
    workerConcurrency: readPositiveIntegerEnv("AI_WORKER_CONCURRENCY", 2),
    maxHistoryMessages: readPositiveIntegerEnv("AI_MAX_HISTORY_MESSAGES", 16),
    responseTimeoutMs: readPositiveIntegerEnv("AI_RESPONSE_TIMEOUT_MS", 30000),
  },
};

module.exports = { env };
