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
  host: readEnv("HOST", "0.0.0.0"),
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
    maxHistoryMessages: readPositiveIntegerEnv("AI_MAX_HISTORY_MESSAGES", 8),
    responseTimeoutMs: readPositiveIntegerEnv("AI_RESPONSE_TIMEOUT_MS", 30000),
    maxPromptTokens: readPositiveIntegerEnv("AI_MAX_PROMPT_TOKENS", 5000),
    maxCompletionTokens: readPositiveIntegerEnv("AI_MAX_COMPLETION_TOKENS", 550),
    maxKnowledgeContextTokens: readPositiveIntegerEnv(
      "AI_MAX_KNOWLEDGE_CONTEXT_TOKENS",
      1700,
    ),
    maxMemoryContextTokens: readPositiveIntegerEnv(
      "AI_MAX_MEMORY_CONTEXT_TOKENS",
      550,
    ),
    memoryUpdateMaxCompletionTokens: readPositiveIntegerEnv(
      "AI_MEMORY_UPDATE_MAX_COMPLETION_TOKENS",
      260,
    ),
    memoryMinMessagesBeforeNewTopic: readPositiveIntegerEnv(
      "AI_MEMORY_MIN_MESSAGES_BEFORE_NEW_TOPIC",
      4,
    ),
  },
};

module.exports = { env };
