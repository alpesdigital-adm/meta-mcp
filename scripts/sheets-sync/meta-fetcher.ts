/**
 * meta-fetcher.ts
 *
 * Fetches ad-level insights from the Meta Marketing API broken down by day.
 * Handles cursor-based pagination and large date ranges via chunking.
 */

import type { SyncConfig } from "./config.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Fields requested from the Insights API.
 * video_p*_watched_actions are separate array fields (not part of `actions`).
 * The 3-second video view is inside `actions` with action_type = "video_view".
 */
const INSIGHT_FIELDS = [
  "campaign_id",
  "campaign_name",
  "adset_id",
  "adset_name",
  "ad_id",
  "ad_name",
  "spend",
  "impressions",
  "reach",
  "actions",
  "action_values",
  "video_p25_watched_actions",
  "video_p50_watched_actions",
  "video_p75_watched_actions",
  "video_p95_watched_actions",
].join(",");

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ActionEntry {
  action_type: string;
  value: string;
}

interface RawInsightRow {
  date_start: string;
  date_stop: string;
  campaign_id: string;
  campaign_name: string;
  adset_id: string;
  adset_name: string;
  ad_id: string;
  ad_name: string;
  spend: string;
  impressions: string;
  reach: string;
  actions?: ActionEntry[];
  action_values?: ActionEntry[];
  video_p25_watched_actions?: ActionEntry[];
  video_p50_watched_actions?: ActionEntry[];
  video_p75_watched_actions?: ActionEntry[];
  video_p95_watched_actions?: ActionEntry[];
}

interface MetaPagedResponse {
  data: RawInsightRow[];
  paging?: {
    cursors?: { before?: string; after?: string };
    next?: string;
  };
}

export interface AdInsightRow {
  date: string;
  campaignName: string;
  campaignId: string;
  adSetName: string;
  adSetId: string;
  adName: string;
  adId: string;
  spend: number;
  impressions: number;
  reach: number;
  linkClicks: number;
  landingPageViews: number;
  leads: number;
  addToWishlist: number;
  addToCart: number;
  initiateCheckout: number;
  purchases: number;
  purchaseValue: number;
  videoView3s: number;
  videoView25: number;
  videoView50: number;
  videoView75: number;
  videoView95: number;
  profileVisits: number;
  newFollowers: number;
  comments: number;
  reactions: number;
  shares: number;
  saves: number;
  conversationsStarted: number;
  messagesReceived: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function actionValue(actions: ActionEntry[] | undefined, type: string): number {
  if (!actions) return 0;
  const entry = actions.find((a) => a.action_type === type);
  return entry ? parseFloat(entry.value) || 0 : 0;
}

function videoWatchedValue(arr: ActionEntry[] | undefined): number {
  if (!arr || arr.length === 0) return 0;
  // These fields always have a single entry; we sum them in case of multiple
  return arr.reduce((sum, e) => sum + (parseFloat(e.value) || 0), 0);
}

function transformRow(raw: RawInsightRow): AdInsightRow {
  const a = raw.actions;
  const av = raw.action_values;

  return {
    date: raw.date_start,
    campaignName: raw.campaign_name,
    campaignId: raw.campaign_id,
    adSetName: raw.adset_name,
    adSetId: raw.adset_id,
    adName: raw.ad_name,
    adId: raw.ad_id,
    spend: parseFloat(raw.spend) || 0,
    impressions: parseInt(raw.impressions, 10) || 0,
    reach: parseInt(raw.reach, 10) || 0,
    linkClicks: actionValue(a, "link_click"),
    landingPageViews: actionValue(a, "landing_page_view"),
    leads: actionValue(a, "lead"),
    addToWishlist: actionValue(a, "add_to_wishlist"),
    addToCart: actionValue(a, "add_to_cart"),
    initiateCheckout: actionValue(a, "initiate_checkout"),
    purchases: actionValue(a, "purchase"),
    purchaseValue: actionValue(av, "purchase"),
    videoView3s: actionValue(a, "video_view"),
    videoView25: videoWatchedValue(raw.video_p25_watched_actions),
    videoView50: videoWatchedValue(raw.video_p50_watched_actions),
    videoView75: videoWatchedValue(raw.video_p75_watched_actions),
    videoView95: videoWatchedValue(raw.video_p95_watched_actions),
    // Instagram / engagement actions
    profileVisits: actionValue(a, "instagram_profile_visit"),
    newFollowers: actionValue(a, "instagram_user_follow"),
    comments: actionValue(a, "comment"),
    reactions: actionValue(a, "post_reaction"),
    shares: actionValue(a, "post"),
    saves: actionValue(a, "onsite_conversion.post_save"),
    conversationsStarted: actionValue(
      a,
      "onsite_conversion.messaging_conversation_started_7d"
    ),
    messagesReceived: actionValue(a, "onsite_conversion.messaging_first_reply"),
  };
}

// ---------------------------------------------------------------------------
// Fetcher
// ---------------------------------------------------------------------------

async function fetchPage(
  url: string,
  config: SyncConfig
): Promise<MetaPagedResponse> {
  const sep = url.includes("?") ? "&" : "?";
  const fullUrl = `${url}${sep}access_token=${config.meta.accessToken}`;

  const response = await fetch(fullUrl);

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Meta API error ${response.status}: ${text}`);
  }

  return response.json() as Promise<MetaPagedResponse>;
}

/**
 * Fetch all pages for a given date range (since..until).
 */
async function fetchInsightsForRange(
  since: string,
  until: string,
  config: SyncConfig
): Promise<AdInsightRow[]> {
  const { baseUrl, apiVersion, adAccountId } = config.meta;

  const params = new URLSearchParams({
    level: "ad",
    time_increment: "1",
    time_range: JSON.stringify({ since, until }),
    fields: INSIGHT_FIELDS,
    limit: "500",
  });

  let url = `${baseUrl}/${apiVersion}/${adAccountId}/insights?${params.toString()}`;
  const rows: AdInsightRow[] = [];

  let page = 0;
  while (url) {
    page++;
    process.stdout.write(`  Página ${page} (${since} → ${until})...\r`);

    const resp = await fetchPage(url, config);

    for (const raw of resp.data) {
      rows.push(transformRow(raw));
    }

    // Follow cursor pagination
    if (resp.paging?.next) {
      // The next URL from Meta already contains all query params, just add access_token
      url = resp.paging.next;
    } else {
      break;
    }

    // Respect basic rate limiting: ~50ms between pages
    await new Promise((r) => setTimeout(r, 50));
  }

  process.stdout.write("\n");
  return rows;
}

/**
 * Split a date range into chunks of `chunkDays` days each.
 */
function splitDateRange(
  since: string,
  until: string,
  chunkDays: number
): Array<{ since: string; until: string }> {
  const chunks: Array<{ since: string; until: string }> = [];
  let current = new Date(since);
  const end = new Date(until);

  while (current <= end) {
    const chunkEnd = new Date(current);
    chunkEnd.setDate(chunkEnd.getDate() + chunkDays - 1);
    if (chunkEnd > end) chunkEnd.setTime(end.getTime());

    chunks.push({
      since: current.toISOString().split("T")[0],
      until: chunkEnd.toISOString().split("T")[0],
    });

    current = new Date(chunkEnd);
    current.setDate(current.getDate() + 1);
  }

  return chunks;
}

/**
 * Fetch insights for a date range, splitting into chunks to avoid timeouts.
 * Uses 7-day chunks which are reliable even with thousands of ads.
 */
export async function fetchInsights(
  since: string,
  until: string,
  config: SyncConfig,
  chunkDays = 7
): Promise<AdInsightRow[]> {
  const chunks = splitDateRange(since, until, chunkDays);
  const allRows: AdInsightRow[] = [];

  console.log(
    `Buscando insights de ${since} a ${until} em ${chunks.length} chunk(s) de ${chunkDays} dias...`
  );

  for (let i = 0; i < chunks.length; i++) {
    const { since: s, until: u } = chunks[i];
    console.log(`  [${i + 1}/${chunks.length}] ${s} → ${u}`);

    const rows = await fetchInsightsForRange(s, u, config);
    allRows.push(...rows);
    console.log(`    ${rows.length} linhas obtidas`);

    // Brief pause between chunks
    if (i < chunks.length - 1) {
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  console.log(`Total de linhas obtidas: ${allRows.length}`);
  return allRows;
}
