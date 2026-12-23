-- Preserve the original delivery estimate for existing orders.
ALTER TABLE "Order" ADD COLUMN "simulationSpeed" INTEGER NOT NULL DEFAULT 1
  CHECK ("simulationSpeed" BETWEEN 1 AND 300);
