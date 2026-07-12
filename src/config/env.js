require("dotenv").config({ quiet: true });

function readEnv(name, fallback = "") {
  return process.env[name] || fallback;
}

const env = {
  port: Number(readEnv("PORT", "8080")),
  host: readEnv("HOST", "127.0.0.1"),
  databaseUrl: readEnv("DATABASE_URL"),
  publicApiUrl: readEnv("PUBLIC_API_URL"),
  corsOrigin: readEnv("CORS_ORIGIN", "http://localhost:3000"),
  channelEncryptionKey: readEnv("CHANNEL_ENCRYPTION_KEY"),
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
};

module.exports = { env };
