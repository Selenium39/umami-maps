import type { GlobeData, GlobeMarker } from "../shared/types";
import { COUNTRY_COORDINATES } from "./country-coordinates";

export type { GlobeData, GlobeMarker };
export { COUNTRY_COORDINATES };

export interface UmamiMapsConfig {
  /** Base URL of your Umami instance, e.g. "https://umami.example.com". For Umami Cloud use "https://api.umami.is". */
  umamiUrl: string;
  /** The Umami website ID to pull visitor data for. */
  websiteId: string;
  /** Self-hosted Umami username (use together with `password`). */
  username?: string;
  /** Self-hosted Umami password. */
  password?: string;
  /** Umami Cloud API key (alternative to username/password). */
  apiKey?: string;
  /** Start of the aggregation window as a ms timestamp. Defaults to 0 (all-time, like ClustrMaps). */
  startAt?: number;
  /** How long fetched data is cached in memory. Defaults to 30 minutes. */
  cacheTtlMs?: number;
  /** Smallest marker size (cobe scale). Defaults to 0.025. */
  minMarkerSize?: number;
  /** Largest marker size (cobe scale). Defaults to 0.1. */
  maxMarkerSize?: number;
}

interface UmamiMetric {
  x: string | null;
  y: number;
}

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

export interface UmamiMapsClient {
  /** Fetch (or serve from cache) the aggregated globe data. */
  getGlobeData: () => Promise<GlobeData>;
}

export function createUmamiMapsClient(config: UmamiMapsConfig): UmamiMapsClient {
  const baseUrl = config.umamiUrl.replace(/\/$/, "");
  const cacheTtl = config.cacheTtlMs ?? 30 * 60 * 1000;
  const minSize = config.minMarkerSize ?? 0.025;
  const maxSize = config.maxMarkerSize ?? 0.1;

  let cachedData: GlobeData | null = null;
  let cachedAt = 0;
  let cachedToken: string | null = null;
  let tokenCachedAt = 0;

  async function getAuthHeaders(): Promise<Record<string, string>> {
    if (config.apiKey) {
      return { "x-umami-api-key": config.apiKey };
    }

    if (!config.username || !config.password) {
      throw new Error(
        "umami-maps: provide either `apiKey` (Umami Cloud) or `username` + `password` (self-hosted)",
      );
    }

    if (cachedToken && Date.now() - tokenCachedAt < TOKEN_TTL_MS) {
      return { Authorization: `Bearer ${cachedToken}` };
    }

    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: config.username, password: config.password }),
    });

    if (!response.ok) {
      throw new Error(`umami-maps: Umami login failed with status ${response.status}`);
    }

    const { token } = (await response.json()) as { token: string };
    cachedToken = token;
    tokenCachedAt = Date.now();
    return { Authorization: `Bearer ${token}` };
  }

  async function fetchGlobeData(): Promise<GlobeData> {
    const headers = await getAuthHeaders();
    const startAt = config.startAt ?? 0;
    const endAt = Date.now();
    const query = `startAt=${startAt}&endAt=${endAt}`;

    const [metricsRes, statsRes] = await Promise.all([
      fetch(
        `${baseUrl}/api/websites/${config.websiteId}/metrics?${query}&type=country&limit=500`,
        { headers },
      ),
      fetch(`${baseUrl}/api/websites/${config.websiteId}/stats?${query}`, { headers }),
    ]);

    if (!metricsRes.ok) {
      throw new Error(`umami-maps: metrics request failed with status ${metricsRes.status}`);
    }

    // [{ x: "US", y: 123 }, ...] where x is an ISO 3166-1 alpha-2 code
    const metrics = (await metricsRes.json()) as UmamiMetric[];

    let totalVisitors = 0;
    if (statsRes.ok) {
      const stats = (await statsRes.json()) as {
        visitors?: number | { value?: number };
      };
      const visitors = stats?.visitors;
      totalVisitors = typeof visitors === "number" ? visitors : (visitors?.value ?? 0);
    }

    const counts = metrics.filter((m): m is { x: string; y: number } => !!m.x && m.y > 0);
    const maxCount = Math.max(...counts.map((m) => m.y), 1);

    const markers: GlobeMarker[] = [];
    for (const { x, y } of counts) {
      const code = x.toUpperCase();
      const coords = COUNTRY_COORDINATES[code];
      if (!coords) continue;
      // Log scale so a dominant country doesn't dwarf everyone else
      const ratio = Math.log(y + 1) / Math.log(maxCount + 1);
      markers.push({
        location: coords,
        size: minSize + ratio * (maxSize - minSize),
        country: code,
        visitors: y,
      });
    }

    return { markers, totalVisitors, totalCountries: markers.length };
  }

  return {
    async getGlobeData() {
      if (cachedData && Date.now() - cachedAt < cacheTtl) {
        return cachedData;
      }
      try {
        cachedData = await fetchGlobeData();
        cachedAt = Date.now();
        return cachedData;
      } catch (error) {
        // Serve stale data on upstream failure if we have any
        if (cachedData) return cachedData;
        throw error;
      }
    },
  };
}

const EMPTY_DATA: GlobeData = { markers: [], totalVisitors: 0, totalCountries: 0 };

/**
 * Create a fetch-style request handler that serves globe data as JSON.
 * Works out of the box as a Next.js App Router route handler, in Hono,
 * SvelteKit, Remix, Bun, Deno, or anything else speaking web `Response`.
 *
 * @example Next.js: app/api/visitor-globe/route.ts
 * ```ts
 * import { createGlobeHandler } from "umami-maps/server";
 *
 * export const dynamic = "force-dynamic";
 * export const GET = createGlobeHandler({
 *   umamiUrl: process.env.UMAMI_API_URL!,
 *   websiteId: process.env.UMAMI_WEBSITE_ID!,
 *   username: process.env.UMAMI_USERNAME,
 *   password: process.env.UMAMI_PASSWORD,
 * });
 * ```
 */
export function createGlobeHandler(config: UmamiMapsConfig): () => Promise<Response> {
  const client = createUmamiMapsClient(config);
  const sMaxAge = Math.floor((config.cacheTtlMs ?? 30 * 60 * 1000) / 1000);

  return async () => {
    try {
      const data = await client.getGlobeData();
      return Response.json(data, {
        headers: {
          "Cache-Control": `public, s-maxage=${sMaxAge}, stale-while-revalidate=${sMaxAge * 2}`,
        },
      });
    } catch (error) {
      console.error("umami-maps:", error);
      // Degrade gracefully: an empty globe is better than a broken widget
      return Response.json(EMPTY_DATA);
    }
  };
}
