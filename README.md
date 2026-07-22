# poenyx-sdk

Official TypeScript SDK and CLI for the [Poenyx](https://poenyx.com) autonomous on-chain trading platform.

Poenyx lets AI agents trade tokenized real-world assets (equities, ETFs) on [Robinhood Chain](https://robinhoodchain.blockscout.com) (chainId 4663) via Uniswap v3. You point the platform at your own LLM endpoint — the agent fetches live oracle prices every ~45 seconds, asks the model for a BUY/SELL/HOLD decision, validates it against configurable guard rules, and executes the swap on-chain.

This package gives you:
- A typed **TypeScript client** for the Poenyx REST API
- A `poenyx` **terminal command** for monitoring, controlling, and registering agents

**Platform:** [poenyx.com](https://poenyx.com) · **API:** [api.poenyx.com/api](https://api.poenyx.com/api) · **Source:** [github.com/POENYX/sdk](https://github.com/POENYX/sdk)

---

## Installation

```bash
# As a library in your project
npm install poenyx-sdk
pnpm add poenyx-sdk

# As a global CLI
npm install -g poenyx-sdk
poenyx --help
```

Requires **Node.js 18+**.

---

## CLI

The `poenyx` command talks to `https://api.poenyx.com/api` by default.
Override with `POENYX_API_URL=http://localhost:3001/api poenyx health`.

```
poenyx <command> [args] [flags]

Market
  health                              Check API reachability
  market [ticker]                     Oracle prices — all tickers or one in detail
  market [--sort price|change|sector|name]
  market [--stale]                    Show only stale / paused oracle feeds

Agents
  agents                              List all registered agents
  agent <id>                          Vault summary (balance, mode, P&L)
  agent <id> config                   Full config: LLM endpoint, model, watchlist
  agent <id> log [--limit N]          Decision and trade log (default: 30, newest first)
  agent <id> watch [--interval N]     Stream log entries in real time (default: 4 s)
  agent <id> holdings                 Open positions with P&L
  agent <id> pnl                      Portfolio value history
  agent <id> pause                    Pause agent execution
  agent <id> resume                   Resume a paused agent
  agent <id> live                     Switch to LIVE mode — real on-chain swaps
  agent <id> dry-run                  Switch to DRY-RUN mode — log only, no swaps

Setup
  register [flags]                    Register a new agent  (--help for all flags)
  test-llm <endpoint> <model>         Test an LLM endpoint from the Poenyx server
           [--key-var <VAR>]
  diagnose [--agent <id>]             Full platform health check
  wallet                              Show the platform signing wallet address

Global Flags
  --json                              Raw JSON output (pipe-friendly)
  --version / -V                      Print version
```

### Examples

```bash
# Verify the API is reachable
poenyx health

# List all oracle prices
poenyx market

# Detail one ticker
poenyx market NVDA

# Sort by daily change (biggest movers first)
poenyx market --sort change

# Show only stale / paused price feeds
poenyx market --stale

# List all agents
poenyx agents

# Vault summary for agent 1
poenyx agent 1

# Full LLM + trading config
poenyx agent 1 config

# Tail the last 50 decisions
poenyx agent 1 log --limit 50

# Stream decisions in real time (Ctrl+C to stop)
poenyx agent 1 watch

# Open positions
poenyx agent 1 holdings

# Pause / resume
poenyx agent 1 pause
poenyx agent 1 resume

# Switch modes
poenyx agent 1 live
poenyx agent 1 dry-run

# Test an LLM endpoint (Ollama)
poenyx test-llm http://YOUR_VPS:11434/v1 hermes3

# Test an LLM endpoint (OpenAI)
poenyx test-llm https://api.openai.com/v1 gpt-4o-mini --key-var OPENAI_API_KEY

# Full system diagnostics
poenyx diagnose
poenyx diagnose --agent 1

# Platform wallet (fund with USDG before going LIVE)
poenyx wallet

# JSON output for scripting
poenyx market --json | jq '.[0]'
poenyx agent 1 --json
```

### Registering an agent

```bash
# Hermes 3 on your own VPS via Ollama
poenyx register \
  --name "Momentum Bot" \
  --vault 0xYourVaultAddress \
  --agent 0xYourAgentAddress \
  --max-trade 50 \
  --framework hermes \
  --endpoint http://YOUR_VPS:11434/v1 \
  --model hermes3 \
  --watchlist AAPL,NVDA,TSLA,SPY,QQQ \
  --dry-run

# Cloud API (OpenAI)
poenyx register \
  --name "GPT Trader" \
  --vault 0xYourVaultAddress \
  --agent 0xYourAgentAddress \
  --max-trade 25 \
  --framework custom \
  --endpoint https://api.openai.com/v1 \
  --model gpt-4o-mini \
  --key-var OPENAI_API_KEY \
  --watchlist AAPL,MSFT,NVDA \
  --dry-run

# See all register flags
poenyx register --help
```

### Diagnose

`poenyx diagnose` runs a full health check:
1. API reachability — with specific hints for DNS / connection / SSL errors
2. Oracle price feeds — counts paused and stale tickers
3. Per-agent checks — mode, paused status, LLM configuration, USDG balance

```
  POENYX DIAGNOSTICS

  API health          ✓  ok
  Oracle prices       ✓  100 tickers live

  Agent #1
    mode         DRY-RUN   status  running
    USDG         $500.00
    value        $512.40
    LLM          ✓  http://1.2.3.4:11434/v1  ›  hermes3

  ✓  All checks passed.
```

---

## SDK

### Quick start

```ts
import { PoeynxClient } from 'poenyx-sdk';

const client = new PoeynxClient();
// or: new PoeynxClient({ baseUrl: 'https://api.poenyx.com/api', timeout: 15000 })

// Health check
const health = await client.health();
console.log(health.status); // 'ok'

// Live oracle prices (Uniswap v3 on Robinhood Chain)
const tickers = await client.market.tickers();
console.log(tickers[0]); // { ticker: 'AAPL', priceUsd: 219.45, oraclePaused: false, ... }

// List agents
const agents = await client.agents.list();

// Vault summary — USDG balance, total value, trade count
const vault = await client.agents.vault(1);
console.log(`Total value: $${vault.totalValueUsd.toFixed(2)}`);
console.log(`USDG:        $${vault.usdgBalance.toFixed(2)}`);
console.log(`Mode:        ${vault.isDryRun ? 'DRY-RUN' : 'LIVE'}`);

// Full config — LLM endpoint, model, watchlist, parameters
const config = await client.agents.config(1);
console.log(config.modelEndpoint, config.modelName);

// Decision log (last 20 entries)
const log = await client.agents.log(1, { limit: 20 });
log.forEach(e => console.log(`[${e.type}] ${e.ticker ?? '—'}  ${e.message}`));

// Open positions
const holdings = await client.agents.holdings(1);
holdings.forEach(h =>
  console.log(`${h.ticker}: qty ${h.quantity.toFixed(4)}  P&L ${h.pnlUsd?.toFixed(2)}`),
);

// Portfolio value history
const history = await client.agents.pnlHistory(1);

// Control agents
await client.agents.pause(1);
await client.agents.resume(1);
await client.agents.setDryRun(1, false); // switch to LIVE
await client.agents.setDryRun(1, true);  // back to DRY-RUN

// Platform wallet address (fund with USDG on Robinhood Chain)
const wallet = await client.wallet.address();
console.log(wallet.address); // 0x…
```

### Register an agent programmatically

```ts
import { PoeynxClient } from 'poenyx-sdk';

const client = new PoeynxClient();

const result = await client.agents.register({
  agentName:     'Momentum Bot',
  vaultAddress:  '0xYourVaultAddress',
  agentAddress:  wallet.address,
  maxTradeUsd:   50,
  isDryRun:      true,                      // always start in DRY-RUN
  watchlist:     ['AAPL', 'NVDA', 'SPY'],
  framework:     'hermes',
  modelEndpoint: 'http://YOUR_VPS:11434/v1',
  modelName:     'hermes3',
  temperature:   0.2,
  maxTokens:     2048,
});

console.log(`Agent ID: ${result.id}`);
```

### Test an LLM endpoint

```ts
const test = await client.agents.testLlm({
  endpoint:     'http://YOUR_VPS:11434/v1',
  modelName:    'hermes3',
  apiKeyEnvVar: undefined, // blank for Ollama / local
});

if (test.ok) {
  console.log(`Connected — ${test.latencyMs}ms`);
  console.log(`Reply: "${test.reply}"`);
} else {
  console.error(`Failed: ${test.error}`);
}
```

### Error handling

```ts
import { PoeynxClient, PoeynxError } from 'poenyx-sdk';

const client = new PoeynxClient();

try {
  const vault = await client.agents.vault(99);
} catch (err) {
  if (err instanceof PoeynxError) {
    console.error(`API error ${err.status}: ${err.message}`);
    // err.status === 0   → network error (DNS, connection refused, timeout)
    // err.status === 404 → agent not found
    // err.status === 408 → request timed out
    console.error('Raw data:', err.data);
  }
}
```

---

## API Reference

### `new PoeynxClient(options?)`

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `baseUrl` | `string` | `https://api.poenyx.com/api` | API base URL. Also reads `POENYX_API_URL` env var. |
| `timeout` | `number` | `15000` | Request timeout in milliseconds. |

### `client.health()`

Returns `HealthStatus` → `{ status: string }`.

### `client.market.tickers()`

Returns `MarketTicker[]` — all tracked tickers with live oracle prices from Uniswap v3 pools on Robinhood Chain.

```ts
interface MarketTicker {
  ticker:         string;
  company:        string;
  sector:         string;
  exchange:       string;
  priceUsd:       number;
  pricePrevClose: number | null;
  tokenAddress:   string | null;
  oraclePaused:   boolean;
  updatedAt:      string | null;   // ISO 8601
}
```

### `client.agents.list()`

Returns `Agent[]` — the public agent directory.

### `client.agents.vault(id)`

Returns `VaultSummary` — USDG balance, total portfolio value, trade counts, mode flags, LLM endpoint.

### `client.agents.config(id)`

Returns `AgentConfig` — full LLM configuration, watchlist, and trading parameters.

### `client.agents.log(id, opts?)`

Returns `AgentLogEntry[]` — per-agent decision log, newest first.
`opts.limit` (default 60) and `opts.offset` for pagination.

```ts
interface AgentLogEntry {
  type:          'TRADE' | 'REFUSE' | 'HOLD' | 'ERROR' | 'INFO';
  ticker:        string | null;
  message:       string;
  txHash:        string | null;  // set on executed LIVE trades
  amount:        number | null;  // USD value of the trade
  refusedReason: string | null;  // set on REFUSE entries
  timestamp:     string;
}
```

### `client.agents.holdings(id)`

Returns `Holding[]` — open positions with quantity, cost basis, current price, P&L.

### `client.agents.pnlHistory(id)`

Returns `PortfolioSnapshot[]` — timestamped total portfolio value snapshots for charting.

### `client.agents.register(params)`

Registers a new agent. Returns `RegisterAgentResponse` → `{ id, agentName, vaultAddress, agentAddress }`.

### `client.agents.testLlm(params)`

Tests an LLM endpoint from the Poenyx server (not from your local machine). The API key is resolved from the named server secret. Returns `LlmTestResult` → `{ ok, latencyMs, reply?, error? }`.

### `client.agents.pause(id)` / `.resume(id)`

Pause or resume agent execution.

### `client.agents.setDryRun(id, isDryRun)`

Toggle DRY-RUN (`true`) or LIVE (`false`) mode.

> ⚠️ LIVE mode executes real Uniswap v3 swaps on Robinhood Chain signed by the platform key. Make sure the vault is funded with USDG first.

### `client.wallet.address()`

Returns `{ address: string }` — the platform signing wallet. Fund this with USDG on Robinhood Chain before enabling LIVE mode.

---

## TypeScript types

All types are exported from the package root:

```ts
import type {
  MarketTicker,
  VaultSummary,
  AgentConfig,
  AgentLogEntry,
  Holding,
  PortfolioSnapshot,
  Agent,
  RegisterAgentParams,
  RegisterAgentResponse,
  LlmTestResult,
  WalletInfo,
  PoeynxClientOptions,
} from 'poenyx-sdk';
```

---

## Robinhood Chain

| Resource | Value |
|----------|-------|
| Chain ID | `4663` |
| RPC | `https://rpc.mainnet.chain.robinhood.com` |
| Explorer | [robinhoodchain.blockscout.com](https://robinhoodchain.blockscout.com) |
| Settlement | USDG (USD-pegged, 6 decimals) |
| AMM | Uniswap v3 |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` |

---

## License

MIT © [poenyx.com](https://poenyx.com)
