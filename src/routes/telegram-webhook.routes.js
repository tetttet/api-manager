const { Router } = require("express");
const controller = require("../controllers/telegram-webhook.controller");

const router = Router();

router.post("/telegram/:integrationId", controller.receiveTelegramUpdate);

module.exports = router;
