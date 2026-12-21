import { config } from "dotenv";
import { defineConfig } from "prisma/config";

config({ quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  // Local generation works on a fresh checkout before Neon is configured.
  datasource: { url: process.env.DIRECT_URL },
});
