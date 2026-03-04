/**
 * scheduler.ts
 *
 * Runs the sync jobs on a schedule using node-cron:
 *  - Every 15 minutes → sync today's data
 *  - Every day at 02:00 → sync last 7 days (late attribution)
 *
 * Starts with an immediate "today" sync so there's no wait for the first run.
 */

import cron from "node-cron";
import { runSync } from "./sync-runner.js";

async function safeRun(mode: Parameters<typeof runSync>[0]): Promise<void> {
  try {
    await runSync(mode);
  } catch (err) {
    console.error(`[scheduler] Erro no sync ${mode}:`, err);
  }
}

export function startScheduler(): void {
  console.log("Scheduler iniciado.");
  console.log("  → Sync TODAY a cada 15 minutos");
  console.log("  → Sync DAILY (últimos 7 dias) todo dia às 02:00\n");

  // Run immediately on start so data is up to date right away
  console.log("Executando sync inicial (today)...");
  safeRun("today");

  // Every 15 minutes: refresh today's data
  cron.schedule("*/15 * * * *", () => {
    console.log(`\n[${new Date().toISOString()}] Iniciando sync TODAY (agendado)`);
    safeRun("today");
  });

  // Once a day at 02:00: refresh last 7 days for late attribution
  cron.schedule("0 2 * * *", () => {
    console.log(`\n[${new Date().toISOString()}] Iniciando sync DAILY (agendado)`);
    safeRun("daily");
  });
}
