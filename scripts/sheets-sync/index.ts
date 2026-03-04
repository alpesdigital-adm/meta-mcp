#!/usr/bin/env tsx
/**
 * index.ts  —  Meta Ads → Google Sheets Sync
 *
 * Usage:
 *   npx tsx scripts/sheets-sync/index.ts --mode initial    # carga inicial 90 dias
 *   npx tsx scripts/sheets-sync/index.ts --mode daily      # atualiza últimos 7 dias
 *   npx tsx scripts/sheets-sync/index.ts --mode today      # atualiza somente hoje
 *   npx tsx scripts/sheets-sync/index.ts --mode schedule   # inicia o agendador
 *
 * Or via npm scripts:
 *   npm run sync:initial
 *   npm run sync:daily
 *   npm run sync:today
 *   npm run sync:schedule
 */

import { runSync, type SyncMode } from "./sync-runner.js";
import { startScheduler } from "./scheduler.js";

const VALID_MODES: SyncMode[] = ["initial", "daily", "today"];

function parseMode(): SyncMode | "schedule" {
  const idx = process.argv.indexOf("--mode");
  if (idx === -1 || !process.argv[idx + 1]) {
    console.error(
      "Uso: index.ts --mode <initial|daily|today|schedule>\n" +
        "\n" +
        "  initial   → Carga inicial dos últimos 90 dias\n" +
        "  daily     → Atualiza os últimos 7 dias (atribuição tardia)\n" +
        "  today     → Atualiza apenas os dados de hoje\n" +
        "  schedule  → Inicia o agendador (15 min + diário)\n"
    );
    process.exit(1);
  }
  const mode = process.argv[idx + 1] as SyncMode | "schedule";
  if (![...VALID_MODES, "schedule"].includes(mode)) {
    console.error(`Modo inválido: "${mode}". Use: initial | daily | today | schedule`);
    process.exit(1);
  }
  return mode;
}

async function main(): Promise<void> {
  const mode = parseMode();

  if (mode === "schedule") {
    startScheduler();
    // Keep process alive
    process.on("SIGINT", () => {
      console.log("\nEncerrando scheduler...");
      process.exit(0);
    });
    return;
  }

  await runSync(mode);
}

main().catch((err) => {
  console.error("Erro fatal:", err);
  process.exit(1);
});
