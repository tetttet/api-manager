const workflowModel = require("../models/workflow-observability.model");
const {
  getTelegramAiQueue,
  telegramAiQueueName,
} = require("../queues/telegram-ai.queue");

function getErrorMessage(error) {
  return error instanceof Error ? error.message : "Unknown error";
}

async function getTelegramQueueState() {
  try {
    const queue = getTelegramAiQueue();
    const [counts, isPaused] = await Promise.all([
      queue.getJobCounts(
        "waiting",
        "active",
        "delayed",
        "completed",
        "failed",
        "paused",
      ),
      queue.isPaused(),
    ]);

    return {
      available: true,
      name: telegramAiQueueName,
      isPaused,
      counts,
      error: null,
    };
  } catch (error) {
    return {
      available: false,
      name: telegramAiQueueName,
      isPaused: null,
      counts: {},
      error: getErrorMessage(error),
    };
  }
}

async function getRuns(req, res, next) {
  try {
    const snapshot = await workflowModel.getWorkflowRunsSnapshot(
      req.accountId,
      req.workspaceId,
    );

    res.json(snapshot);
  } catch (error) {
    next(error);
  }
}

async function getQueues(req, res, next) {
  try {
    const [queue, snapshot] = await Promise.all([
      getTelegramQueueState(),
      workflowModel.getWorkflowQueuesSnapshot(req.accountId, req.workspaceId),
    ]);

    res.json({
      queue,
      ...snapshot,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getQueues,
  getRuns,
};
