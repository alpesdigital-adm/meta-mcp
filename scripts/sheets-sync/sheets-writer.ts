/**
 * sheets-writer.ts
 *
 * Read/write interface for Google Sheets using a service account.
 * Strategy: read all rows → remove the date range being refreshed → write back with new data.
 */

import { google } from "googleapis";
import type { SyncConfig, ServiceAccountCredentials } from "./config.js";
import type { AdInsightRow } from "./meta-fetcher.js";

// ---------------------------------------------------------------------------
// Column definitions (order matters — matches the sheet)
// ---------------------------------------------------------------------------

export const SHEET_HEADERS = [
  "Data",
  "Nome da Campanha",
  "ID da Campanha",
  "Nome do Ad Set",
  "ID do Ad Set",
  "Nome do Ad",
  "ID do Ad",
  "Valor Gasto",
  "Impressões",
  "Alcance",
  "Cliques no Link",
  "Visitas à Landing Page",
  "Leads",
  "Add na Lista de Desejos",
  "Add no Carrinho",
  "Initiate Checkout",
  "Compras",
  "Valor das Compras",
  "Video View 3s",
  "Video View 25%",
  "Video View 50%",
  "Video View 75%",
  "Video View 95%",
  "Visitas ao Perfil",
  "Novos Seguidores Instagram",
  "Comentários",
  "Reações",
  "Compartilhamentos",
  "Salvamentos",
  "Conversas Iniciadas",
  "Mensagens Recebidas",
];

// DATE_COLUMN_INDEX = 0  (column A, "Data")
const DATE_COL = 0;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function rowToValues(r: AdInsightRow): (string | number)[] {
  return [
    r.date,
    r.campaignName,
    r.campaignId,
    r.adSetName,
    r.adSetId,
    r.adName,
    r.adId,
    r.spend,
    r.impressions,
    r.reach,
    r.linkClicks,
    r.landingPageViews,
    r.leads,
    r.addToWishlist,
    r.addToCart,
    r.initiateCheckout,
    r.purchases,
    r.purchaseValue,
    r.videoView3s,
    r.videoView25,
    r.videoView50,
    r.videoView75,
    r.videoView95,
    r.profileVisits,
    r.newFollowers,
    r.comments,
    r.reactions,
    r.shares,
    r.saves,
    r.conversationsStarted,
    r.messagesReceived,
  ];
}

function valuesToRow(values: (string | number | null | undefined)[]): AdInsightRow {
  const num = (v: string | number | null | undefined) =>
    v === "" || v == null ? 0 : parseFloat(String(v)) || 0;
  return {
    date: String(values[0] ?? ""),
    campaignName: String(values[1] ?? ""),
    campaignId: String(values[2] ?? ""),
    adSetName: String(values[3] ?? ""),
    adSetId: String(values[4] ?? ""),
    adName: String(values[5] ?? ""),
    adId: String(values[6] ?? ""),
    spend: num(values[7]),
    impressions: num(values[8]),
    reach: num(values[9]),
    linkClicks: num(values[10]),
    landingPageViews: num(values[11]),
    leads: num(values[12]),
    addToWishlist: num(values[13]),
    addToCart: num(values[14]),
    initiateCheckout: num(values[15]),
    purchases: num(values[16]),
    purchaseValue: num(values[17]),
    videoView3s: num(values[18]),
    videoView25: num(values[19]),
    videoView50: num(values[20]),
    videoView75: num(values[21]),
    videoView95: num(values[22]),
    profileVisits: num(values[23]),
    newFollowers: num(values[24]),
    comments: num(values[25]),
    reactions: num(values[26]),
    shares: num(values[27]),
    saves: num(values[28]),
    conversationsStarted: num(values[29]),
    messagesReceived: num(values[30]),
  };
}

// ---------------------------------------------------------------------------
// SheetsWriter class
// ---------------------------------------------------------------------------

export class SheetsWriter {
  private spreadsheetId: string;
  private sheetName: string;
  private sheets: ReturnType<typeof google.sheets>;

  constructor(config: SyncConfig) {
    this.spreadsheetId = config.sheets.spreadsheetId;
    this.sheetName = config.sheets.sheetName;

    const auth = new google.auth.GoogleAuth({
      credentials: config.sheets.credentials as ServiceAccountCredentials & {
        [key: string]: unknown;
      },
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });

    this.sheets = google.sheets({ version: "v4", auth });
  }

  /** Ensure the sheet tab exists; create it if not. */
  async ensureSheet(): Promise<void> {
    const meta = await this.sheets.spreadsheets.get({
      spreadsheetId: this.spreadsheetId,
    });

    const exists = meta.data.sheets?.some(
      (s) => s.properties?.title === this.sheetName
    );

    if (!exists) {
      await this.sheets.spreadsheets.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: {
          requests: [
            {
              addSheet: {
                properties: { title: this.sheetName },
              },
            },
          ],
        },
      });
      console.log(`Aba "${this.sheetName}" criada.`);
    }
  }

  /** Write the header row if row 1 is empty. */
  async ensureHeaders(): Promise<void> {
    const res = await this.sheets.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: `${this.sheetName}!A1:A1`,
    });

    const firstCell = res.data.values?.[0]?.[0];
    if (!firstCell) {
      await this.sheets.spreadsheets.values.update({
        spreadsheetId: this.spreadsheetId,
        range: `${this.sheetName}!A1`,
        valueInputOption: "USER_ENTERED",
        requestBody: { values: [SHEET_HEADERS] },
      });
      console.log("Cabeçalhos escritos.");
    }
  }

  /**
   * Read all data rows (excluding header) from the sheet.
   * Returns an array of AdInsightRow objects.
   */
  async readAllRows(): Promise<AdInsightRow[]> {
    const res = await this.sheets.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: `${this.sheetName}!A2:ZZ`,
    });

    const rawValues = res.data.values ?? [];
    return rawValues
      .filter((row) => row[DATE_COL]) // skip blank rows
      .map((row) => valuesToRow(row as (string | number | null | undefined)[]));
  }

  /**
   * Full replace: clear everything and write header + all rows.
   * Used for the initial 90-day load.
   */
  async writeAll(rows: AdInsightRow[]): Promise<void> {
    const range = `${this.sheetName}!A:${columnLetter(SHEET_HEADERS.length - 1)}`;

    // Clear existing data
    await this.sheets.spreadsheets.values.clear({
      spreadsheetId: this.spreadsheetId,
      range,
    });

    if (rows.length === 0) {
      await this.sheets.spreadsheets.values.update({
        spreadsheetId: this.spreadsheetId,
        range: `${this.sheetName}!A1`,
        valueInputOption: "USER_ENTERED",
        requestBody: { values: [SHEET_HEADERS] },
      });
      return;
    }

    const values: (string | number)[][] = [
      SHEET_HEADERS,
      ...rows.map(rowToValues),
    ];

    await this.batchWrite(values);
    console.log(`${rows.length} linhas escritas na planilha.`);
  }

  /**
   * Partial refresh: remove rows whose date falls within [since, until],
   * then append the new rows for that range.
   * Keeps all other dates intact.
   */
  async mergeRows(
    newRows: AdInsightRow[],
    since: string,
    until: string
  ): Promise<void> {
    console.log(`Lendo dados existentes da planilha...`);
    const existing = await this.readAllRows();

    // Remove rows in the refresh window
    const kept = existing.filter((r) => r.date < since || r.date > until);

    // Merge and sort by date, then campaign, ad set, ad
    const merged = [...kept, ...newRows].sort((a, b) => {
      const dc = a.date.localeCompare(b.date);
      if (dc !== 0) return dc;
      const cc = a.campaignName.localeCompare(b.campaignName);
      if (cc !== 0) return cc;
      const sc = a.adSetName.localeCompare(b.adSetName);
      if (sc !== 0) return sc;
      return a.adName.localeCompare(b.adName);
    });

    console.log(
      `Mantidas: ${kept.length} linhas | Novas: ${newRows.length} | Total: ${merged.length}`
    );

    const values: (string | number)[][] = [
      SHEET_HEADERS,
      ...merged.map(rowToValues),
    ];

    const range = `${this.sheetName}!A:${columnLetter(SHEET_HEADERS.length - 1)}`;
    await this.sheets.spreadsheets.values.clear({
      spreadsheetId: this.spreadsheetId,
      range,
    });

    await this.batchWrite(values);
    console.log(`Planilha atualizada com ${merged.length} linhas no total.`);
  }

  /**
   * Write values in batches of 10 000 rows to avoid Sheets API payload limits.
   */
  private async batchWrite(values: (string | number)[][]): Promise<void> {
    const BATCH = 10_000;

    if (values.length <= BATCH) {
      await this.sheets.spreadsheets.values.update({
        spreadsheetId: this.spreadsheetId,
        range: `${this.sheetName}!A1`,
        valueInputOption: "USER_ENTERED",
        requestBody: { values },
      });
      return;
    }

    // Write first batch starting at row 1
    let startRow = 1;
    for (let i = 0; i < values.length; i += BATCH) {
      const chunk = values.slice(i, i + BATCH);
      await this.sheets.spreadsheets.values.update({
        spreadsheetId: this.spreadsheetId,
        range: `${this.sheetName}!A${startRow}`,
        valueInputOption: "USER_ENTERED",
        requestBody: { values: chunk },
      });
      startRow += chunk.length;
      process.stdout.write(`  Escrito até linha ${startRow - 1}...\r`);
    }
    process.stdout.write("\n");
  }
}

/** Convert 0-based column index to letter (0→A, 25→Z, 26→AA, …) */
function columnLetter(index: number): string {
  let result = "";
  let n = index;
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}
