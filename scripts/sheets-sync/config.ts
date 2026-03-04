import { readFileSync } from "fs";
import { resolve } from "path";
import { config as dotenvConfig } from "dotenv";

dotenvConfig({ path: resolve(process.cwd(), ".env") });

export interface SyncConfig {
  meta: {
    accessToken: string;
    adAccountId: string;
    appSecret?: string;
    apiVersion: string;
    baseUrl: string;
  };
  sheets: {
    spreadsheetId: string;
    sheetName: string;
    credentials: ServiceAccountCredentials;
  };
}

export interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
  [key: string]: unknown;
}

export function loadConfig(): SyncConfig {
  const metaToken = process.env.META_ACCESS_TOKEN;
  if (!metaToken) throw new Error("META_ACCESS_TOKEN is required");

  const accountId = process.env.META_AD_ACCOUNT_ID;
  if (!accountId) throw new Error("META_AD_ACCOUNT_ID is required");

  const sheetsId = process.env.GOOGLE_SHEETS_ID;
  if (!sheetsId) throw new Error("GOOGLE_SHEETS_ID is required");

  let credentials: ServiceAccountCredentials;

  const credentialsPath = process.env.GOOGLE_CREDENTIALS_PATH;
  if (credentialsPath) {
    const raw = readFileSync(resolve(process.cwd(), credentialsPath), "utf8");
    credentials = JSON.parse(raw) as ServiceAccountCredentials;
  } else {
    const clientEmail = process.env.GOOGLE_CLIENT_EMAIL;
    const privateKey = process.env.GOOGLE_PRIVATE_KEY;
    if (!clientEmail || !privateKey) {
      throw new Error(
        "Provide GOOGLE_CREDENTIALS_PATH, or both GOOGLE_CLIENT_EMAIL and GOOGLE_PRIVATE_KEY"
      );
    }
    credentials = {
      type: "service_account",
      client_email: clientEmail,
      private_key: privateKey.replace(/\\n/g, "\n"),
    };
  }

  return {
    meta: {
      accessToken: metaToken,
      adAccountId: accountId.startsWith("act_") ? accountId : `act_${accountId}`,
      appSecret: process.env.META_APP_SECRET,
      apiVersion: process.env.META_API_VERSION || "v23.0",
      baseUrl: "https://graph.facebook.com",
    },
    sheets: {
      spreadsheetId: sheetsId,
      sheetName: process.env.SHEET_NAME || "Meta Ads Data",
      credentials,
    },
  };
}

/** Returns YYYY-MM-DD for a date offset from today (negative = past) */
export function offsetDate(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().split("T")[0];
}

/** Returns today as YYYY-MM-DD */
export function today(): string {
  return new Date().toISOString().split("T")[0];
}
