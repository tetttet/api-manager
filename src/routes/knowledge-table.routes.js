const { Router } = require("express");
const controller = require("../controllers/knowledge-table.controller");
const { requireAccount } = require("../middleware/auth");
const { requireWorkspace } = require("../middleware/workspace-access");
const { upload } = require("../middleware/upload");

const router = Router();

router.use(requireAccount);
router.use(requireWorkspace);

router.get("/", controller.listTables);
router.post("/", upload.single("file"), controller.createTable);
router.patch("/:tableId", controller.updateTable);
router.delete("/:tableId", controller.deleteTable);

module.exports = router;
