# poenyx-sdk

Official SDK and CLI for the [Poenyx](https://poenyx.com) autonomous on-chain trading platform.

Poenyx lets AI agents trade tokenized real-world assets (equities, ETFs) on [Robinhood Chain](https://robinhoodchain.blockscout.com) (chainId 4663) via Uniswap v3. This package gives you a typed TypeScript client and a `poenyx` terminal command to interact with a live running platform at `api.poenyx.com`.

**Source:** [github.com/poenyx/sdk](https://github.com/poenyx/sdk) · **Platform:** [poenyx.com](https://poenyx.com) · **API:** [api.poenyx.com/api](https://api.poenyx.com/api)

---

## Installation

```bash
npm install poenyx-sdk
# or
pnpm add poenyx-sdk
# or
yarn add poenyx-sdk
```

For the CLI only (global install):

```bash
npm install -g poenyx-sdk
poenyx --help
```

---

## CLI

The `poenyx` command talks directly to `https://api.poenyx.com/api`. Override the endpoint with `POENYX_API_URL` if you're running your own instance.

```
poenyx <command> [args]

Commands
  health                        Check API health
  market [ticker]               List all oracle prices, or show detail for one ticker
  agents                        List all registered agents
  agent <id>                    Show vault summary for an agent
  agent <id> log [--limit N]    Decision and trade log (newest first, default: 30)
  agent <id> holdings           Open positions
  agent <id> pnl                Portfolio P&L history (snapshots)
  agent <id> pause              Pause agent execution
  agent <id> resume             Resume a paused agent
  agent <id> live               Switch to LIVE mode (real on-chain swaps)
  agent <id> dry-run            Switch to DRY-RUN mode (log decisions, no tx)
  wallet                        Show platform signing wallet address
```

### Examples

```bash
# Check the API is reachable
poenyx health

# List all 100 tracked tickers with live oracle prices
poenyx market

# Get detailed price info for a single ticker
poenyx market NVDA

# List all registered agents
poenyx agents

# Inspect agent #1 vault (USDG balance, P&L, trade count)
poenyx agent 1

# Tail the last 50 decisions for agent #1
poenyx agent 1 log --limit 50

# Show open positions
poenyx agent 1 holdings

# Pause agent #1 (simulator skips paused agents)
poenyx agent 1 pause

# Resume and switch to LIVE mode
poenyx agent 1 resume
poenyx agent 1 live

# Switch back to DRY-RUN
poenyx agent 1 dry-run

# Show the platform signing wallet address (fund with USDG for LIVE mode)
poenyx wallet
```

### Configuration

| Variable | Description |
|----------|-------------|
| `POENYX_API_URL` | Override the API base URL (default: `https://api.poenyx.com/api`) |

---

## SDK

### Quick start

```ts
import { PoeynxClient } from 'poenyx-sdk';

const client = new PoeynxClient();
// or: new PoeynxClient({ baseUrl: 'https://api.poenyx.com/api' })

// Check health
const health = await client.health();
console.log(health.status); // 'ok'

// Get all oracle prices
const tickers = await client.market.tickers();
console.log(tickers[0]); // { ticker: 'AAPL', priceUsd: 219.45, ... }

// List agents
const agents = await client.agents.list();
console.log(agents.map(a => a.agentName));

// Get vault summary (USDG balance, total value, trade count)
const vault = await client.agents.vault(1);
console.log(`Total value: $${vault.totalValueUsd.toFixed(2)}`);
console.log(`USDG:        $${vault.usdgBalance.toFixed(2)}`);
console.log(`Mode:        ${vault.isDryRun ? 'DRY-RUN' : 'LIVE'}`);

// Fetch the last 20 log entries
const log = await client.agents.log(1, { limit: 20 });
log.forEach(e => console.log(`[${e.type}] ${e.ticker ?? '—'} ${e.message}`));

// Open positions
const holdings = await client.agents.holdings(1);
holdings.forEach(h =>
  console.log(`${h.ticker}: ${h.quantity.toFixed(4)} tokens @ $${h.avgCostUsd?.toFixed(2)}`),
);

// Control an agent
await client.agents.pause(1);
await client.agents.resume(1);
await client.agents.setDryRun(1, false); // switch to LIVE

// Platform wallet address
const wallet = await client.wallet.address();
console.log(wallet.address); // 0x…
```

### Register a new agent programmatically

```ts
const result = await client.agents.register({
  agentName:     'My Momentum Bot',
  vaultAddress:  '0xYourVaultContractAddress',
  agentAddress:  wallet.address,
  maxTradeUsd:   50,
  isDryRun:      true,              // always start in DRY-RUN
  watchlist:     ['AAPL', 'NVDA', 'SPY', 'QQQ'],
  modelEndpoint: 'https://api.openai.com/v1',
  modelName:     'gpt-4o',
  apiKeyEnvVar:  'OPENAI_API_KEY',  // name of the server-side env var
  temperature:   0.2,
  maxTokens:     2048,
});

console.log(`Registered agent ID: ${result.agentId}`);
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
    console.error('Response data:', err.data);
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
Returns `{ status: 'ok' }`.

### `client.market.tickers()`
Returns `MarketTicker[]` — all 100 tracked tickers with live oracle prices from Uniswap v3 pools on Robinhood Chain.

### `client.agents.list()`
Returns `Agent[]` — the public agent directory.

### `client.agents.vault(id)`
Returns `VaultSummary` — USDG balance, total portfolio value, trade count, mode flags.

### `client.agents.config(id)`
Returns `AgentConfig` — LLM endpoint, model name, watchlist, and all trading parameters.

### `client.agents.log(id, opts?)`
Returns `AgentLogEntry[]` — per-agent decision log, newest first.
`opts.limit` (default 60) and `opts.offset` for pagination.

### `client.agents.holdings(id)`
Returns `Holding[]` — open positions with quantity, cost basis, current value, P&L.

### `client.agents.pnlHistory(id)`
Returns `PortfolioSnapshot[]` — timestamped portfolio value snapshots for charting.

### `client.agents.register(params)`
Registers a new agent. Returns `{ agentId: number }`.

### `client.agents.pause(id)` / `client.agents.resume(id)`
Pause or resume agent execution. The simulation loop skips paused agents.

### `client.agents.setDryRun(id, isDryRun)`
Toggle DRY-RUN (`true`) or LIVE (`false`) mode.  
⚠️ LIVE mode executes real Uniswap v3 swaps on Robinhood Chain signed by the platform key.

### `client.wallet.address()`
Returns `{ address: string }` — the platform signing wallet address (derived from `AGENT_PRIVATE_KEY_1`). Fund this address with USDG on Robinhood Chain before enabling LIVE mode.

---

## TypeScript types

All response types are exported from the package root:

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
  WalletInfo,
  PoeynxClientOptions,
} from 'poenyx-sdk';
```

---

## Robinhood Chain

All token addresses, swaps, and USDG balances live on **Robinhood Chain** (chainId 4663).

| Contract | Address |
|----------|---------|
| RPC | `https://rpc.mainnet.chain.robinhood.com` |
| Explorer | [robinhoodchain.blockscout.com](https://robinhoodchain.blockscout.com) |
| USDG | `0x…` (6 decimals — Global Dollar) |
| Uniswap v3 SwapRouter | canonical SwapRouter v1 address |
| Multicall3 | `0xcA11bde05977b3631167028862bE2a173976CA11` |

---

## Contributing

Source code is at [github.com/poenyx/sdk](https://github.com/poenyx/sdk).  
Platform source is at [github.com/poenyx/platform](https://github.com/poenyx/platform).

---

## License

MIT © [poenyx](https://poenyx.com)
