const app = require("./src/app");
const { env } = require("./src/config/env");

const server = app.listen(env.port, env.host, () => {
  console.log(`Server started: http://${env.host}:${env.port}`);
});

server.on("error", (error) => {
  console.error(`Server failed to start: ${error.message}`);
  process.exit(1);
});
