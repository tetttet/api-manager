const { Worker } = require("bullmq");

const { createRedisConnection } = require("../config/redis");
const { env } = require("../config/env");
const { telegramAiQueueName } = require("../queues/telegram-ai.queue");
const {
  processTelegramAiReplyJob,
} = require("../services/telegram-ai-reply.service");

const connection = createRedisConnection();
let isShuttingDown = false;

const worker = new Worker(
  telegramAiQueueName,
  async (job) => processTelegramAiReplyJob(job.data, { id: job.id }),
  {
    connection,
    concurrency: env.ai.workerConcurrency,
  },
);

worker.on("completed", (job, result) => {
  console.log(
    `Telegram AI reply job completed: ${job.id} ${JSON.stringify(result)}`,
  );
});

worker.on("failed", (job, error) => {
  console.error(
    `Telegram AI reply job failed: ${job?.id || "unknown"} ${error.message}`,
  );
});

worker.on("error", (error) => {
  console.error(`Telegram AI reply worker error: ${error.message}`);
});

async function shutdown(signal) {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  console.log(`Telegram AI reply worker received ${signal}. Shutting down.`);

  try {
    await worker.close();
    await connection.quit();
    process.exit(0);
  } catch (error) {
    console.error(`Telegram AI reply worker shutdown failed: ${error.message}`);
    process.exit(1);
  }
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

console.log(
  `Telegram AI reply worker started for queue "${telegramAiQueueName}" with concurrency ${env.ai.workerConcurrency}.`,
);
