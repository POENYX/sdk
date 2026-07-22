import type { AgentConfig, AgentLogEntry, Agent, Holding, HealthStatus, MarketTicker, PoeynxClientOptions, PortfolioSnapshot, RegisterAgentParams, VaultSummary, WalletInfo } from './types.js';
export declare class PoeynxError extends Error {
    readonly name = "PoeynxError";
    readonly status: number;
    readonly data: unknown;
    constructor(message: string, status: number, data?: unknown);
}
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
export declare class PoeynxClient {
    private readonly baseUrl;
    private readonly timeout;
    constructor(options?: PoeynxClientOptions);
    private get;
    private post;
    /** Returns `{ status: 'ok' }` if the API is reachable. */
    health(): Promise<HealthStatus>;
    readonly market: {
        /**
         * Returns all 100 tracked tickers with live oracle prices from
         * Uniswap v3 pools on Robinhood Chain (chainId 4663).
         */
        tickers: () => Promise<MarketTicker[]>;
    };
    readonly agents: {
        /** Returns the public agent directory (all registered agents). */
        list: () => Promise<Agent[]>;
        /** Full LLM + market configuration for a specific agent. */
        config: (id: number) => Promise<AgentConfig>;
        /**
         * Live vault summary: USDG balance, total portfolio value,
         * trade counts, and mode flags.
         */
        vault: (id: number) => Promise<VaultSummary>;
        /**
         * Per-agent decision and trade log, newest entries first.
         * @param id     Agent ID
         * @param opts   Pagination — `limit` (default 60) and `offset`
         */
        log: (id: number, opts?: {
            limit?: number;
            offset?: number;
        }) => Promise<AgentLogEntry[]>;
        /** Open positions for a specific agent. */
        holdings: (id: number) => Promise<Holding[]>;
        /** Portfolio value snapshots for charting. */
        pnlHistory: (id: number) => Promise<PortfolioSnapshot[]>;
        /**
         * Register a new agent on the Poenyx platform.
         * Returns the new agent's numeric ID.
         */
        register: (params: RegisterAgentParams) => Promise<{
            agentId: number;
        }>;
        /** Pause agent — the simulation loop skips paused agents. */
        pause: (id: number) => Promise<void>;
        /** Resume a paused agent. */
        resume: (id: number) => Promise<void>;
        /**
         * Toggle DRY-RUN / LIVE mode.
         * In LIVE mode the agent signs real Uniswap v3 swaps on Robinhood Chain.
         */
        setDryRun: (id: number, isDryRun: boolean) => Promise<void>;
    };
    readonly wallet: {
        /**
         * Returns the on-chain address derived from the platform signing key
         * (AGENT_PRIVATE_KEY_1). Fund this wallet with USDG on Robinhood Chain
         * before enabling LIVE mode.
         */
        address: () => Promise<WalletInfo>;
    };
}
//# sourceMappingURL=client.d.ts.map