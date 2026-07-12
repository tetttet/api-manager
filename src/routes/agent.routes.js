const { Router } = require("express");
const controller = require("../controllers/agent.controller");
const channelController = require("../controllers/agent-channel.controller");
const { requireAccount } = require("../middleware/auth");
const { requireWorkspace } = require("../middleware/workspace-access");

const router = Router();

router.use(requireAccount);
router.use(requireWorkspace);

router.get("/", controller.listAgents);
router.post("/", controller.createAgent);
router.patch("/:agentId", controller.updateAgent);
router.delete("/:agentId", controller.deleteAgent);
router.get("/:agentId/channels", channelController.listAgentChannels);
router.post(
  "/:agentId/channels/telegram",
  channelController.connectTelegramChannel,
);
router.delete(
  "/:agentId/channels/telegram",
  channelController.disconnectTelegramChannel,
);
router.get("/:agentId/connection-state", controller.getConnectionState);
router.put("/:agentId/connection-state", controller.saveConnectionState);

module.exports = router;
