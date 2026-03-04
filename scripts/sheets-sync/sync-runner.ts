/**
 * sync-runner.ts
 *
 * Orchestrates the three sync modes:
 *  - initial  → fetch last 90 days, full replace
 *  - daily    → fetch last 7 days, merge (handles late attribution)
 *  - today    → fetch today only, merge
 */

import { loadConfig, offsetDate, today } from "./config.js";
import { fetchInsights } from "./meta-fetcher.js";
import { SheetsWriter } from "./sheets-writer.js";

export type SyncMode = "initial" | "daily" | "today";

export async function runSync(mode: SyncMode): Promise<void> {
  const start = Date.now();
  const config = loadConfig();
  const writer = new SheetsWriter(config);

  let since: string;
  let until: string;

  switch (mode) {
    case "initial":
      since = offsetDate(-89); // 90 days including today
      until = today();
      break;
    case "daily":
      since = offsetDate(-6); // last 7 days including today
      until = today();
      break;
    case "today":
      since = today();
      until = today();
      break;
  }

  console.log(`\n=== Sync ${mode.toUpperCase()} ===`);
  console.log(`Período: ${since} → ${until}`);
  console.log(`Conta de anúncios: ${config.meta.adAccountId}`);
  console.log(`Planilha: ${config.sheets.spreadsheetId}`);
  console.log(`Aba: ${config.sheets.sheetName}\n`);

  // 1. Ensure sheet and headers exist
  await writer.ensureSheet();
  await writer.ensureHeaders();

  // 2. Fetch insights from Meta API
  const rows = await fetchInsights(since, until, config);

  if (rows.length === 0) {
    console.log("Nenhum dado retornado pela API do Meta para o período.");
  }

  // 3. Write to Google Sheets
  if (mode === "initial") {
    console.log("\nEscrevendo todos os dados na planilha (carga inicial)...");
    await writer.writeAll(rows);
  } else {
    console.log(`\nAtualizando planilha para o período ${since} → ${until}...`);
    await writer.mergeRows(rows, since, until);
  }

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log(`\nSync ${mode} concluído em ${elapsed}s.`);
}
