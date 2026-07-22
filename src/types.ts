// ── Poenyx SDK — TypeScript types ────────────────────────────────────────────
// All shapes match the live API at https://api.poenyx.com/api

export interface MarketTicker {
  ticker:         string;
  company:        string;
  sector:         string;
  exchange:       string;
  priceUsd:       number;
  pricePrevClose: number | null;
  tokenAddress:   string | null;
  oraclePaused:   boolean;
  updatedAt:      string | null;
}

export interface VaultSummary {
  id:             number;
  agentName:      string | null;
  agentStatus:    string;
  isDryRun:       boolean;
  isPaused:       boolean;
  totalValueUsd:  number;
  usdgBalance:    number;
  tradeCount:     number;
  tradesRefused:  number;
  maxTradeUsd:    number;
  vaultAddress:   string;
  agentAddress:   string;
  watchlist:      string[] | null;
  modelEndpoint:  string | null;
  modelName:      string | null;
}

export interface AgentConfig {
  id:             number;
  agentName:      string | null;
  framework:      string | null;
  modelEndpoint:  string | null;
  modelName:      string | null;
  apiKeyEnvVar:   string | null;
  temperature:    number | null;
  maxTokens:      number | null;
  watchlist:      string[] | null;
  maxTradeUsd:    number;
  isDryRun:       boolean;
  isPaused:       boolean;
  vaultAddress:   string;
  agentAddress:   string;
}

export interface AgentLogEntry {
  id:            number;
  agentId:       number | null;
  timestamp:     string;
  type:          'TRADE' | 'REFUSE' | 'HOLD' | 'ERROR' | 'INFO' | string;
  ticker:        string | null;
  message:       string;
  txHash:        string | null;
  amount:        number | null;
  priceUsd:      number | null;
  venue:         string | null;
  refusedReason: string | null;
}

export interface Holding {
  id:              number;
  agentId:         number;
  ticker:          string;
  direction:       string;
  quantity:        number;
  avgCostUsd:      number | null;
  currentPriceUsd: number | null;
  valueUsd:        number | null;
  pnlUsd:          number | null;
  pnlPct:          number | null;
}

export interface PortfolioSnapshot {
  id:            number;
  agentId:       number | null;
  timestamp:     string;
  totalValueUsd: number;
}

export interface Agent {
  id:           number;
  agentName:    string | null;
  agentStatus:  string;
  totalValueUsd:number;
  tradeCount:   number;
  isDryRun:     boolean;
  isPaused:     boolean;
}

export interface HealthStatus {
  status: string;
}

export interface WalletInfo {
  address: string;
}

export interface RegisterAgentParams {
  agentName:     string;
  vaultAddress:  string;
  agentAddress:  string;
  maxTradeUsd:   number;
  isDryRun?:     boolean;
  watchlist?:    string[];
  framework?:    string;
  modelEndpoint?:string;
  modelName?:    string;
  apiKeyEnvVar?: string;
  temperature?:  number;
  maxTokens?:    number;
}

export interface RegisterAgentResponse {
  id:           number;
  agentName:    string;
  vaultAddress: string;
  agentAddress: string;
}

export interface LlmTestResult {
  ok:        boolean;
  latencyMs: number;
  reply?:    string;
  error?:    string;
}

export interface PoeynxClientOptions {
  /** Base URL for the Poenyx API. Defaults to https://api.poenyx.com/api */
  baseUrl?: string;
  /** Request timeout in milliseconds. Defaults to 15000 */
  timeout?: number;
}
