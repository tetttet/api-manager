const { Router } = require("express");
const controller = require("../controllers/knowledge-base.controller");
const { requireAccount } = require("../middleware/auth");
const { requireWorkspace } = require("../middleware/workspace-access");
const { upload } = require("../middleware/upload");

const router = Router();

router.use(requireAccount);
router.use(requireWorkspace);

router.get("/", controller.getGeneralState);
router.post("/knowledge-bases", controller.createKnowledgeBase);
router.patch("/knowledge-bases/:knowledgeBaseId", controller.updateKnowledgeBase);
router.delete("/knowledge-bases/:knowledgeBaseId", controller.deleteKnowledgeBase);
router.post(
  "/knowledge-bases/:knowledgeBaseId/sources",
  upload.single("file"),
  controller.createSource,
);
router.patch(
  "/knowledge-bases/:knowledgeBaseId/sources/:sourceId",
  upload.single("file"),
  controller.updateSource,
);
router.delete(
  "/knowledge-bases/:knowledgeBaseId/sources/:sourceId",
  controller.deleteSource,
);
router.post(
  "/knowledge-bases/:knowledgeBaseId/sources/delete",
  controller.deleteSources,
);

module.exports = router;
