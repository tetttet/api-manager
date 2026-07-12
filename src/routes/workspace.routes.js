const { Router } = require("express");
const controller = require("../controllers/workspace.controller");
const { requireAccount } = require("../middleware/auth");

const router = Router();

router.use(requireAccount);

router.get("/", controller.listWorkspaces);
router.post("/", controller.createWorkspace);
router.get("/:workspaceId", controller.getWorkspace);
router.patch("/:workspaceId", controller.updateWorkspace);

module.exports = router;
