const { Router } = require("express");
const { clerkMiddleware } = require("@clerk/express");

const agentRoutes = require("./agent.routes");
const knowledgeBaseRoutes = require("./knowledge-base.routes");
const knowledgeTableRoutes = require("./knowledge-table.routes");
const telegramWebhookRoutes = require("./telegram-webhook.routes");
const workflowRoutes = require("./workflow.routes");
const workspaceRoutes = require("./workspace.routes");
const { env } = require("../config/env");
const { requireBearerAuthorization } = require("../middleware/auth");

const router = Router();
const protectedApiMiddleware = [
  requireBearerAuthorization,
  clerkMiddleware({
    secretKey: env.clerk.secretKey,
    publishableKey: env.clerk.publishableKey,
  }),
];

router.use("/webhooks", telegramWebhookRoutes);
router.use("/workspaces", protectedApiMiddleware, workspaceRoutes);
router.use("/agents", protectedApiMiddleware, agentRoutes);
router.use("/knowledge-base/general", protectedApiMiddleware, knowledgeBaseRoutes);
router.use("/knowledge-base/tables", protectedApiMiddleware, knowledgeTableRoutes);
router.use("/workflows", protectedApiMiddleware, workflowRoutes);

module.exports = router;
