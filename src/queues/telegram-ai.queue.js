const { Queue } = require("bullmq");

const { getQueueRedisConnection } = require("../config/redis");

const telegramAiQueueName = "telegram-ai-replies";

let telegramAiQueue = null;

function getTelegramAiQueue() {
  if (!telegramAiQueue) {
    telegramAiQueue = new Queue(telegramAiQueueName, {
      connection: getQueueRedisConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 3000,
        },
        removeOnComplete: {
          age: 24 * 60 * 60,
          count: 5000,
        },
        removeOnFail: {
          age: 7 * 24 * 60 * 60,
          count: 10000,
        },
      },
    });
  }

  return telegramAiQueue;
}

function buildTelegramAiReplyJobId(integrationId, telegramUpdateId) {
  return `telegram-ai-reply:${integrationId}:${telegramUpdateId}`;
}

async function enqueueTelegramAiReplyJob(jobData) {
  const telegramUpdateId = String(jobData.telegramUpdateId);

  return getTelegramAiQueue().add(
    "send-reply",
    {
      ...jobData,
      telegramUpdateId,
    },
    {
      jobId: buildTelegramAiReplyJobId(jobData.integrationId, telegramUpdateId),
    },
  );
}

module.exports = {
  buildTelegramAiReplyJobId,
  enqueueTelegramAiReplyJob,
  getTelegramAiQueue,
  telegramAiQueueName,
};
