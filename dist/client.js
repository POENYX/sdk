const DEFAULT_BASE_URL = 'https://api.poenyx.com/api';
const DEFAULT_TIMEOUT = 15_000;
// ── Error class ───────────────────────────────────────────────────────────────
export class PoeynxError extends Error {
    name = 'PoeynxError';
    status;
    data;
    constructor(message, status, data) {
        super(message);
        Object.setPrototypeOf(this, new.target.prototype);
        this.status = status;
        this.data = data;
    }
}
// ── Internal fetch helper ─────────────────────────────────────────────────────
async function apiFetch(baseUrl, path, timeout, init = {}) {
    const url = `${baseUrl}${path}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    let res;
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
    }
    catch (err) {
        clearTimeout(timer);
        if (err instanceof Error && err.name === 'AbortError') {
            throw new PoeynxError(`Request timed out after ${timeout}ms`, 408);
        }
        throw new PoeynxError(err instanceof Error ? err.message : 'Network error', 0);
    }
    clearTimeout(timer);
    if (!res.ok) {
        let data = null;
        try {
            data = await res.json();
        }
        catch { /* ignore */ }
        const msg = data?.['message'] ??
            data?.['error'] ??
            res.statusText;
        throw new PoeynxError(msg, res.status, data);
    }
    if (res.status === 204 || res.headers.get('content-length') === '0') {
        return undefined;
    }
    return res.json();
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
    baseUrl;
    timeout;
    constructor(options) {
        this.baseUrl =
            options?.baseUrl?.replace(/\/+$/, '') ??
                (typeof process !== 'undefined' ? process.env['POENYX_API_URL'] ?? DEFAULT_BASE_URL : DEFAULT_BASE_URL);
        this.timeout = options?.timeout ?? DEFAULT_TIMEOUT;
    }
    get(path) {
        return apiFetch(this.baseUrl, path, this.timeout);
    }
    post(path, body) {
        return apiFetch(this.baseUrl, path, this.timeout, {
            method: 'POST',
            body: JSON.stringify(body),
        });
    }
    // ── Health ──────────────────────────────────────────────────────────────────
    /** Returns `{ status: 'ok' }` if the API is reachable. */
    health() {
        return this.get('/healthz');
    }
    // ── Market ──────────────────────────────────────────────────────────────────
    market = {
        /**
         * Returns all 100 tracked tickers with live oracle prices from
         * Uniswap v3 pools on Robinhood Chain (chainId 4663).
         */
        tickers: () => this.get('/market/tickers'),
    };
    // ── Agents ──────────────────────────────────────────────────────────────────
    agents = {
        /** Returns the public agent directory (all registered agents). */
        list: () => this.get('/directory/agents'),
        /** Full LLM + market configuration for a specific agent. */
        config: (id) => this.get(`/agents/${id}/config`),
        /**
         * Live vault summary: USDG balance, total portfolio value,
         * trade counts, and mode flags.
         */
        vault: (id) => this.get(`/agents/${id}/vault`),
        /**
         * Per-agent decision and trade log, newest entries first.
         * @param id     Agent ID
         * @param opts   Pagination — `limit` (default 60) and `offset`
         */
        log: (id, opts) => {
            const q = new URLSearchParams();
            if (opts?.limit != null)
                q.set('limit', String(opts.limit));
            if (opts?.offset != null)
                q.set('offset', String(opts.offset));
            const qs = q.size ? `?${q}` : '';
            return this.get(`/agents/${id}/log${qs}`);
        },
        /** Open positions for a specific agent. */
        holdings: (id) => this.get(`/holdings?agentId=${id}`),
        /** Portfolio value snapshots for charting. */
        pnlHistory: (id) => this.get(`/agents/${id}/pnl-history`),
        /**
         * Register a new agent on the Poenyx platform.
         * Returns the new agent's numeric ID.
         */
        register: (params) => this.post('/agents/register', params),
        /** Pause agent — the simulation loop skips paused agents. */
        pause: (id) => this.post('/agent/pause', { agentId: id, isPaused: true }),
        /** Resume a paused agent. */
        resume: (id) => this.post('/agent/pause', { agentId: id, isPaused: false }),
        /**
         * Toggle DRY-RUN / LIVE mode.
         * In LIVE mode the agent signs real Uniswap v3 swaps on Robinhood Chain.
         */
        setDryRun: (id, isDryRun) => this.post('/agent/dry-run', { agentId: id, isDryRun }),
    };
    // ── Wallet ───────────────────────────────────────────────────────────────────
    wallet = {
        /**
         * Returns the on-chain address derived from the platform signing key
         * (AGENT_PRIVATE_KEY_1). Fund this wallet with USDG on Robinhood Chain
         * before enabling LIVE mode.
         */
        address: () => this.get('/agent/wallet'),
    };
}
//# sourceMappingURL=client.js.map