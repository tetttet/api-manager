const express = require("express");
const cors = require("cors");

const routes = require("./routes");
const { env } = require("./config/env");
const { notFoundHandler, errorHandler } = require("./middleware/error-handler");

const app = express();

app.use(
  cors({
    origin: env.corsOrigin,
    credentials: true,
  }),
);
app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

app.get("/", (req, res) => {
  res.send("Express сервер работает");
});

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    service: "ai-manager-express-server",
  });
});

app.use("/api", routes);
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
