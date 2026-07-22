import type {
  AgentConfig,
  AgentLogEntry,
  Agent,
  Holding,
  HealthStatus,
  LlmTestResult,
  MarketTicker,
  PoeynxClientOptions,
  PortfolioSnapshot,
  RegisterAgentParams,
  RegisterAgentResponse,
  VaultSummary,
  WalletInfo,
} from './types.js';

const DEFAULT_BASE_URL = 'https://api.poenyx.com/api';
const DEFAULT_TIMEOUT  = 15_000;

// ── Error class ───────────────────────────────────────────────────────────────

export class PoeynxError extends Error {
  override readonly name = 'PoeynxError';
  readonly status: number;
  readonly data: unknown;

  constructor(message: string, status: number, data?: unknown) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
    this.status = status;
    this.data   = data;
  }
}

// ── Internal fetch helper ─────────────────────────────────────────────────────

async function apiFetch<T>(
  baseUrl: string,
  path: string,
  timeout: number,
  init: RequestInit = {},
): Promise<T> {
  const url = `${baseUrl}${path}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...init.headers,
      },
    });
  } catch (err: unknown) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === 'AbortError') {
      throw new PoeynxError(`Request timed out after ${timeout}ms`, 408);
    }
    throw new PoeynxError(
      err instanceof Error ? err.message : 'Network error',
      0,
    );
  }

  clearTimeout(timer);

  if (!res.ok) {
    let data: unknown = null;
    try { data = await res.json(); } catch { /* ignore */ }
    const msg =
      (data as Record<string, unknown> | null)?.['message'] as string ??
      (data as Record<string, unknown> | null)?.['error']   as string ??
      res.statusText;
    throw new PoeynxError(msg, res.status, data);
  }

  if (res.status === 204 || res.headers.get('content-length') === '0') {
    return undefined as unknown as T;
  }

  return res.json() as Promise<T>;
}

// ── PoeynxClient ──────────────────────────────────────────────────────────────

/**
 * Official TypeScript client for the Poenyx REST API.
 *
 * ```ts
 * import { PoeynxClient } from 'poenyx-sdk';
 *
 * const client = new PoeynxClient();
 * const tickers = await client.market.tickers();
 * const vault   = await client.agents.vault(1);
 * ```
 *
 * Configuration precedence:
 *   1. Constructor options
 *   2. `POENYX_API_URL` environment variable
 *   3. Default: https://api.poenyx.com/api
 */
export class PoeynxClient {
  private readonly baseUrl: string;
  private readonly timeout: number;

  constructor(options?: PoeynxClientOptions) {
    this.baseUrl =
      options?.baseUrl?.replace(/\/+$/, '') ??
      (typeof process !== 'undefined' ? process.env['POENYX_API_URL'] ?? DEFAULT_BASE_URL : DEFAULT_BASE_URL);
    this.timeout = options?.timeout ?? DEFAULT_TIMEOUT;
  }

  private get<T>(path: string): Promise<T> {
    return apiFetch<T>(this.baseUrl, path, this.timeout);
  }

  private post<T>(path: string, body: unknown): Promise<T> {
    return apiFetch<T>(this.baseUrl, path, this.timeout, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  // ── Health ──────────────────────────────────────────────────────────────────

  /** Returns `{ status: 'ok' }` if the API is reachable. */
  health(): Promise<HealthStatus> {
    return this.get('/healthz');
  }

  // ── Market ──────────────────────────────────────────────────────────────────

  readonly market = {
    /**
     * Returns all tracked tickers with live oracle prices from
     * Uniswap v3 pools on Robinhood Chain (chainId 4663).
     */
    tickers: (): Promise<MarketTicker[]> => this.get('/market/tickers'),
  };

  // ── Agents ──────────────────────────────────────────────────────────────────

  readonly agents = {
    /** Returns the public agent directory (all registered agents). */
    list: (): Promise<Agent[]> => this.get('/directory/agents'),

    /** Full LLM + market configuration for a specific agent. */
    config: (id: number): Promise<AgentConfig> =>
      this.get(`/agents/${id}/config`),

    /**
     * Live vault summary: USDG balance, total portfolio value,
     * trade counts, and mode flags.
     */
    vault: (id: number): Promise<VaultSummary> =>
      this.get(`/agents/${id}/vault`),

    /**
     * Per-agent decision and trade log, newest entries first.
     * @param id     Agent ID
     * @param opts   Pagination — `limit` (default 60) and `offset`
     */
    log: (id: number, opts?: { limit?: number; offset?: number }): Promise<AgentLogEntry[]> => {
      const q = new URLSearchParams();
      if (opts?.limit  != null) q.set('limit',  String(opts.limit));
      if (opts?.offset != null) q.set('offset', String(opts.offset));
      const qs = q.size ? `?${q}` : '';
      return this.get(`/agents/${id}/log${qs}`);
    },

    /** Open positions for a specific agent. */
    holdings: (id: number): Promise<Holding[]> =>
      this.get(`/holdings?agentId=${id}`),

    /** Portfolio value snapshots for charting. */
    pnlHistory: (id: number): Promise<PortfolioSnapshot[]> =>
      this.get(`/agents/${id}/pnl-history`),

    /**
     * Register a new agent on the Poenyx platform.
     * Returns the new agent's details including its numeric ID.
     */
    register: (params: RegisterAgentParams): Promise<RegisterAgentResponse> =>
      this.post('/agents/register', params),

    /** Pause agent — the simulation loop skips paused agents. */
    pause: (id: number): Promise<void> =>
      this.post('/agent/pause', { agentId: id, isPaused: true }),

    /** Resume a paused agent. */
    resume: (id: number): Promise<void> =>
      this.post('/agent/pause', { agentId: id, isPaused: false }),

    /**
     * Toggle DRY-RUN / LIVE mode.
     * In LIVE mode the agent signs real Uniswap v3 swaps on Robinhood Chain.
     */
    setDryRun: (id: number, isDryRun: boolean): Promise<void> =>
      this.post('/agent/dry-run', { agentId: id, isDryRun }),

    /**
     * Test an LLM endpoint from the Poenyx server.
     * Sends a one-word test prompt and returns latency + model reply.
     * The API key is resolved server-side from `apiKeyEnvVar` — it must
     * already be set as a Poenyx server secret.
     */
    testLlm: (params: {
      endpoint:     string;
      modelName:    string;
      apiKeyEnvVar?: string;
    }): Promise<LlmTestResult> =>
      this.post('/agents/test-llm', params),
  };

  // ── Wallet ───────────────────────────────────────────────────────────────────

  readonly wallet = {
    /**
     * Returns the on-chain address derived from the platform signing key.
     * Fund this wallet with USDG on Robinhood Chain before enabling LIVE mode.
     */
    address: (): Promise<WalletInfo> => this.get('/agent/wallet'),
  };
}
