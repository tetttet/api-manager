const { Router } = require("express");
const controller = require("../controllers/workflow.controller");
const { requireAccount } = require("../middleware/auth");
const { requireWorkspace } = require("../middleware/workspace-access");

const router = Router();

router.use(requireAccount);
router.use(requireWorkspace);

router.get("/runs", controller.getRuns);
router.get("/queues", controller.getQueues);

module.exports = router;
