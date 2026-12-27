import { buildApp } from "./app.js";
import { env } from "./lib/env.js";
import { prisma } from "./lib/prisma.js";
import { IikoSyncScheduler } from "./services/IikoSyncScheduler.js";

const app = await buildApp();

try {
  await app.listen({ port: env.API_PORT, host: "0.0.0.0" });
  IikoSyncScheduler.create(app.log).start(env.IIKO_SYNC_INTERVAL_MINUTES);
} catch (error) {
  app.log.error(error);
  await prisma.$disconnect();
  process.exit(1);
}
