#!/usr/bin/env node
/**
 * poenyx — CLI for the Poenyx autonomous on-chain trading platform.
 *
 * All commands talk to https://api.poenyx.com/api by default.
 * Override with: POENYX_API_URL=http://localhost:3001/api poenyx health
 */

import { PoeynxClient, PoeynxError } from './client.js';
import type {
  AgentConfig,
  AgentLogEntry,
  Holding,
  LlmTestResult,
  MarketTicker,
  RegisterAgentParams,
  VaultSummary,
  Agent,
} from './types.js';

const VERSION = '0.2.0';

// ── ANSI colour helpers ───────────────────────────────────────────────────────
const isTTY = process.stdout.isTTY;
const c = {
  reset:   isTTY ? '\x1b[0m'  : '',
  bold:    isTTY ? '\x1b[1m'  : '',
  dim:     isTTY ? '\x1b[2m'  : '',
  green:   isTTY ? '\x1b[32m' : '',
  yellow:  isTTY ? '\x1b[33m' : '',
  cyan:    isTTY ? '\x1b[36m' : '',
  red:     isTTY ? '\x1b[31m' : '',
  magenta: isTTY ? '\x1b[35m' : '',
};

const G = (s: string) => `${c.green}${s}${c.reset}`;
const Y = (s: string) => `${c.yellow}${s}${c.reset}`;
const R = (s: string) => `${c.red}${s}${c.reset}`;
const C = (s: string) => `${c.cyan}${s}${c.reset}`;
const B = (s: string) => `${c.bold}${s}${c.reset}`;
const D = (s: string) => `${c.dim}${s}${c.reset}`;
const M = (s: string) => `${c.magenta}${s}${c.reset}`;

// ── Formatting ────────────────────────────────────────────────────────────────

const usd = (n: number | null | undefined) =>
  n == null ? D('—') : (n >= 0 ? G : R)(`$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

const pct = (n: number | null | undefined) =>
  n == null ? D('—') : (n >= 0 ? G : R)(`${n >= 0 ? '+' : ''}${n.toFixed(2)}%`);

const ts = (s: string) => {
  const d = new Date(s);
  return `${d.toLocaleDateString('en-US', { month: 'short', day: '2-digit' })} ${d.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
};

const tsAge = (s: string) => {
  const secs = Math.floor((Date.now() - new Date(s).getTime()) / 1000);
  if (secs < 60)   return `${secs}s ago`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  return `${Math.floor(secs / 3600)}h ago`;
};

function stripAnsi(s: string) {
  return s.replace(/\x1b\[[0-9;]*m/g, '');
}

function pad(s: string, w: number, right = false): string {
  const len = stripAnsi(s).length;
  const p   = Math.max(0, w - len);
  return right ? ' '.repeat(p) + s : s + ' '.repeat(p);
}

function table(rows: string[][], headers?: string[]): void {
  const all    = headers ? [headers, ...rows] : rows;
  const cols   = Math.max(...all.map(r => r.length));
  const widths: number[] = [];
  for (let i = 0; i < cols; i++) {
    widths[i] = Math.max(...all.map(r => stripAnsi(r[i] ?? '').length));
  }
  const sep = widths.map(w => '─'.repeat(w + 2)).join('┬');

  if (headers) {
    console.log(headers.map((h, i) => ' ' + pad(B(h), widths[i]! + B('').length)).join(D('│')));
    console.log(D('┼' + sep + '┼'));
  }
  for (const row of rows) {
    console.log(row.map((cell, i) => ' ' + pad(cell, widths[i]! + (cell.length - stripAnsi(cell).length))).join(D('│')));
  }
}

function header(title: string, sub?: string): void {
  console.log('');
  console.log(`  ${B(title)}${sub ? D(`  ·  ${sub}`) : ''}`);
  console.log(`  ${D('─'.repeat(62))}`);
}

function bullet(label: string, value: string, warn?: string): void {
  const w = warn ? `  ${Y(warn)}` : '';
  console.log(`  ${pad(D(label), 22)} ${value}${w}`);
}

function logEntry(e: AgentLogEntry): void {
  const col: Record<string, (s: string) => string> = {
    TRADE: G, REFUSE: R, HOLD: Y, ERROR: R, INFO: C,
  };
  const paint   = col[e.type] ?? ((s: string) => s);
  const typePad = pad(paint(e.type), 6);
  const time    = D(ts(e.timestamp));
  const ticker  = e.ticker ? B(pad(e.ticker, 5)) : D(pad('—', 5));
  const amount  = e.amount ? Y(`$${e.amount.toFixed(2)}`) : D('       ');
  const reason  = e.refusedReason ? D(` ← ${e.refusedReason}`) : '';
  const hash    = e.txHash ? D(` tx:${e.txHash.slice(0, 10)}…`) : '';
  console.log(`  ${time}  ${typePad}  ${ticker}  ${amount}  ${D(e.message.slice(0, 52))}${reason}${hash}`);
}

// ── Network-error diagnosis ───────────────────────────────────────────────────

function diagnoseNetworkError(err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('ECONNREFUSED')) {
    console.log(Y('  → The server is not accepting connections on this address.'));
    console.log(D('    Verify POENYX_API_URL or check that the server is running.'));
  } else if (msg.includes('ENOTFOUND') || msg.includes('getaddrinfo')) {
    console.log(Y('  → DNS lookup failed — hostname not found or no internet.'));
    console.log(D('    Try: curl https://api.poenyx.com/api/healthz'));
  } else if (msg.includes('408') || msg.includes('timed out')) {
    console.log(Y('  → Request timed out. The API may be overloaded or unreachable.'));
  } else if (msg.includes('certificate') || msg.includes('SSL') || msg.includes('TLS')) {
    console.log(Y('  → SSL/TLS certificate error.'));
    console.log(D('    Check: NODE_EXTRA_CA_CERTS, or verify the endpoint URL.'));
  } else if (msg.includes('fetch')) {
    console.log(Y('  → Network error. Check your internet connection.'));
    console.log(D(`    Detail: ${msg}`));
  }
}

function diagnoseLlmError(error: string, keyVar?: string): void {
  if (error.includes('ECONNREFUSED') || error.includes('ENOTFOUND')) {
    console.log(Y('  Hint: endpoint not reachable from the Poenyx server.'));
    console.log(D('        The port must be publicly accessible (firewall/NAT rules).'));
    console.log(D('        For Ollama: OLLAMA_HOST=0.0.0.0 ollama serve  +  ufw allow 11434/tcp'));
  } else if (error.includes('401') || error.includes('Unauthorized') || error.includes('invalid_api_key')) {
    const varHint = keyVar ? `"${keyVar}"` : 'your API key env var';
    console.log(Y(`  Hint: authentication failed — check that ${varHint} is set as a Poenyx server secret.`));
  } else if (error.includes('404') || error.includes('Not Found') || error.includes('model not found')) {
    console.log(Y('  Hint: model not found on this endpoint.'));
    console.log(D('        For Ollama: ollama list  →  use the exact name shown.'));
    console.log(D('        For OpenAI: check available models at platform.openai.com.'));
  } else if (error.includes('408') || error.includes('timeout')) {
    console.log(Y('  Hint: timed out (15 s). The model may be too slow or still loading.'));
    console.log(D('        For Ollama first-run: wait ~30 s then retry.'));
  } else if (error.includes('429')) {
    console.log(Y('  Hint: rate-limited. Wait a moment and retry.'));
  } else if (error.includes('context length') || error.includes('max_tokens')) {
    console.log(Y('  Hint: lower max_tokens or use a model with a larger context window.'));
  }
}

// ── Flag parser ───────────────────────────────────────────────────────────────

function parseFlags(argv: string[]): Record<string, string | boolean> {
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    }
  }
  return flags;
}

// ── JSON output helper ────────────────────────────────────────────────────────

let jsonMode = false;

function jsonOut(data: unknown): void {
  console.log(JSON.stringify(data, null, 2));
}

// ── Client ────────────────────────────────────────────────────────────────────

const client = new PoeynxClient();

// ═══════════════════════════════════════════════════════════════════════════════
// COMMANDS
// ═══════════════════════════════════════════════════════════════════════════════

// ── health ────────────────────────────────────────────────────────────────────

async function cmdHealth(): Promise<void> {
  const h = await client.health();
  if (jsonMode) { jsonOut(h); return; }
  header('HEALTH CHECK', 'api.poenyx.com');
  bullet('status', h.status === 'ok' ? G('✓  ok') : R(h.status));
  const base = (process.env['POENYX_API_URL'] ?? 'https://api.poenyx.com/api');
  bullet('endpoint', D(base));
  console.log('');
}

// ── market ────────────────────────────────────────────────────────────────────

async function cmdMarket(filterTicker?: string, flags: Record<string, string | boolean> = {}): Promise<void> {
  const tickers: MarketTicker[] = await client.market.tickers();

  // Optional stale filter (oracle not updated in >3 min)
  const showStale = flags['stale'] === true;
  let list = filterTicker
    ? tickers.filter(t => t.ticker.toUpperCase() === filterTicker.toUpperCase())
    : tickers;

  if (showStale) {
    list = list.filter(t => {
      if (!t.updatedAt) return true;
      return (Date.now() - new Date(t.updatedAt).getTime()) > 3 * 60 * 1000;
    });
  }

  // Sort
  const sort = String(flags['sort'] ?? '');
  if (sort === 'price') {
    list = [...list].sort((a, b) => b.priceUsd - a.priceUsd);
  } else if (sort === 'change') {
    list = [...list].sort((a, b) => {
      const ca = a.pricePrevClose ? (a.priceUsd - a.pricePrevClose) / a.pricePrevClose : 0;
      const cb = b.pricePrevClose ? (b.priceUsd - b.pricePrevClose) / b.pricePrevClose : 0;
      return cb - ca;
    });
  } else if (sort === 'sector') {
    list = [...list].sort((a, b) => a.sector.localeCompare(b.sector));
  } else if (sort === 'name') {
    list = [...list].sort((a, b) => a.ticker.localeCompare(b.ticker));
  }

  if (list.length === 0) {
    if (jsonMode) { jsonOut([]); return; }
    console.log(R(`  No tickers matched${filterTicker ? ` "${filterTicker}"` : ''}${showStale ? ' (--stale filter)' : ''}.`));
    process.exit(1);
  }

  if (jsonMode) { jsonOut(list); return; }

  // Single-ticker detail view
  if (filterTicker && list.length === 1) {
    const t = list[0]!;
    const chg = t.pricePrevClose
      ? ((t.priceUsd - t.pricePrevClose) / t.pricePrevClose * 100) : null;
    const age = t.updatedAt ? (Date.now() - new Date(t.updatedAt).getTime()) : Infinity;
    const stale = age > 3 * 60 * 1000;

    header(`${t.ticker}`, t.company);
    bullet('price',    Y(`$${t.priceUsd.toFixed(4)}`));
    bullet('change',   pct(chg));
    bullet('sector',   D(t.sector));
    bullet('exchange', D(t.exchange));
    bullet('oracle',   t.oraclePaused ? R('paused') : stale ? Y('stale') : G('live'),
                       stale && !t.oraclePaused ? `last update ${t.updatedAt ? tsAge(t.updatedAt) : 'unknown'}` : undefined);
    bullet('token',    D(t.tokenAddress ?? '—'));
    bullet('updated',  D(t.updatedAt ? ts(t.updatedAt) : '—'));
    console.log('');
    return;
  }

  // Table view
  header('MARKET', `${list.length} tickers · Robinhood Chain${showStale ? ' · stale only' : ''}${sort ? ` · sorted by ${sort}` : ''}`);
  const rows = list.map(t => {
    const chg   = t.pricePrevClose ? ((t.priceUsd - t.pricePrevClose) / t.pricePrevClose * 100) : null;
    const age   = t.updatedAt ? (Date.now() - new Date(t.updatedAt).getTime()) : Infinity;
    const stale = age > 3 * 60 * 1000;
    return [
      B(t.ticker),
      D(t.company.slice(0, 28)),
      Y(`$${t.priceUsd.toFixed(4)}`),
      pct(chg),
      t.oraclePaused ? R('paused') : stale ? Y('stale') : G('live'),
      D(t.sector.slice(0, 22)),
    ];
  });
  table(rows, ['TICKER', 'COMPANY', 'PRICE', 'CHG', 'ORACLE', 'SECTOR']);
  console.log('');
}

// ── agents ────────────────────────────────────────────────────────────────────

async function cmdAgentsList(): Promise<void> {
  const agents: Agent[] = await client.agents.list();
  if (jsonMode) { jsonOut(agents); return; }
  if (agents.length === 0) {
    header('AGENTS', 'none registered');
    console.log(D('  No agents registered.'));
    console.log(D('  Register one: poenyx register --help'));
    console.log('');
    return;
  }
  header('AGENTS', `${agents.length} registered`);
  const rows = agents.map(a => [
    B(String(a.id)),
    a.agentName ? B(a.agentName) : D('unnamed'),
    a.isDryRun ? Y('DRY-RUN') : G('LIVE'),
    a.isPaused ? R('paused') : G('running'),
    usd(a.totalValueUsd),
    D(String(a.tradeCount)),
  ]);
  table(rows, ['ID', 'NAME', 'MODE', 'STATUS', 'VALUE', 'TRADES']);
  console.log('');
}

// ── agent vault ───────────────────────────────────────────────────────────────

async function cmdAgentVault(id: number): Promise<void> {
  const v: VaultSummary = await client.agents.vault(id);
  if (jsonMode) { jsonOut(v); return; }
  header(`AGENT #${id}`, v.agentName ?? 'unnamed');
  bullet('status',        v.isPaused ? R('paused') : G('running'));
  bullet('mode',          v.isDryRun ? Y('DRY-RUN') : G('LIVE'));
  bullet('total value',   usd(v.totalValueUsd));
  bullet('USDG balance',  usd(v.usdgBalance),
         !v.isDryRun && v.usdgBalance < 10 ? '⚠ low — top up before LIVE trading' : undefined);
  bullet('max per trade', usd(v.maxTradeUsd));
  bullet('trades',        D(`${v.tradeCount} executed · ${v.tradesRefused} refused`));
  bullet('LLM endpoint',  v.modelEndpoint ? D(v.modelEndpoint) : R('not set'));
  bullet('model',         v.modelName ? D(v.modelName) : R('not set'));
  bullet('watchlist',     D((v.watchlist ?? []).join(', ') || '—'));
  bullet('agent wallet',  C(v.agentAddress));
  bullet('vault address', D(v.vaultAddress));
  if (!v.modelEndpoint) {
    console.log('');
    console.log(Y(`  ⚠ LLM endpoint is not configured — this agent cannot make trading decisions.`));
    console.log(D(`    Fix: poenyx.com/app/${id}/settings  or  see: poenyx agent ${id} config`));
  }
  console.log('');
}

// ── agent config ──────────────────────────────────────────────────────────────

async function cmdAgentConfig(id: number): Promise<void> {
  const cfg: AgentConfig = await client.agents.config(id);
  if (jsonMode) { jsonOut(cfg); return; }
  header(`CONFIG  ›  Agent #${id}`, cfg.agentName ?? 'unnamed');

  console.log(`  ${B('Identity')}`);
  bullet('  agent ID',       B(String(cfg.id)));
  bullet('  name',           cfg.agentName ? B(cfg.agentName) : D('unnamed'));
  bullet('  vault address',  D(cfg.vaultAddress));
  bullet('  agent address',  C(cfg.agentAddress));
  console.log('');

  console.log(`  ${B('Trading')}`);
  bullet('  mode',           cfg.isDryRun ? Y('DRY-RUN') : G('LIVE'));
  bullet('  status',         cfg.isPaused ? R('paused') : G('running'));
  bullet('  max trade',      usd(cfg.maxTradeUsd));
  bullet('  watchlist',      D((cfg.watchlist ?? []).join(', ') || '— (all tickers)'));
  console.log('');

  console.log(`  ${B('LLM')}`);
  const hasEndpoint = !!cfg.modelEndpoint;
  const hasModel    = !!cfg.modelName;
  bullet('  framework',     D(cfg.framework ?? '—'));
  bullet('  endpoint',      hasEndpoint ? D(cfg.modelEndpoint!) : R('NOT SET'),
         !hasEndpoint ? '← agent will not call LLM' : undefined);
  bullet('  model',         hasModel ? D(cfg.modelName!) : R('NOT SET'));
  bullet('  api key var',   cfg.apiKeyEnvVar ? M(cfg.apiKeyEnvVar) : D('— (no auth / local)'));
  bullet('  temperature',   D(cfg.temperature != null ? String(cfg.temperature) : '—'));
  bullet('  max tokens',    D(cfg.maxTokens != null ? String(cfg.maxTokens) : '—'));
  console.log('');

  if (!hasEndpoint || !hasModel) {
    console.log(Y(`  ⚠  LLM is not fully configured.`));
    console.log(D(`     Set it at: poenyx.com/app/${id}/settings`));
    console.log(D(`     Or test an endpoint: poenyx test-llm <url> <model>`));
    console.log('');
  }
}

// ── agent log ─────────────────────────────────────────────────────────────────

async function cmdAgentLog(id: number, limit: number): Promise<void> {
  const logs: AgentLogEntry[] = await client.agents.log(id, { limit });
  if (jsonMode) { jsonOut(logs); return; }
  header(`LOG  ›  Agent #${id}`, `last ${limit} entries · newest first`);
  if (logs.length === 0) {
    console.log(D('  No log entries yet. The agent may still be starting up.'));
  } else {
    for (const e of logs) logEntry(e);
  }
  console.log('');
}

// ── agent watch ───────────────────────────────────────────────────────────────

async function cmdAgentWatch(id: number, intervalMs: number): Promise<void> {
  header(`WATCH  ›  Agent #${id}`, `polling every ${(intervalMs / 1000).toFixed(0)}s  ·  Ctrl+C to stop`);

  let lastId  = 0;
  let firstRun = true;
  let errCount = 0;

  const poll = async () => {
    try {
      const logs = await client.agents.log(id, { limit: firstRun ? 25 : 60 });
      errCount = 0;

      if (firstRun) {
        // Print oldest-first so the screen reads top-to-bottom
        for (const e of [...logs].reverse()) {
          logEntry(e);
          if (e.id > lastId) lastId = e.id;
        }
        firstRun = false;
      } else {
        const fresh = logs.filter(e => e.id > lastId);
        for (const e of [...fresh].reverse()) {
          logEntry(e);
          if (e.id > lastId) lastId = e.id;
        }
      }
    } catch (err) {
      errCount++;
      if (errCount === 1) {
        console.log(Y(`\n  ⚠ Poll failed: ${err instanceof Error ? err.message : String(err)}`));
      }
      if (errCount >= 5) {
        console.log(R('  Too many consecutive errors — stopping watch.'));
        clearInterval(handle);
        process.exit(1);
      }
    }
  };

  await poll();
  const handle = setInterval(poll, intervalMs);

  process.on('SIGINT', () => {
    clearInterval(handle);
    console.log('');
    process.exit(0);
  });
}

// ── agent holdings ────────────────────────────────────────────────────────────

async function cmdAgentHoldings(id: number): Promise<void> {
  const holdings: Holding[] = await client.agents.holdings(id);
  if (jsonMode) { jsonOut(holdings); return; }
  header(`HOLDINGS  ›  Agent #${id}`, `${holdings.length} open position${holdings.length !== 1 ? 's' : ''}`);
  if (holdings.length === 0) {
    console.log(D('  No open positions.'));
  } else {
    const rows = holdings.map(h => [
      B(h.ticker),
      D(h.direction),
      D(h.quantity.toFixed(4)),
      usd(h.avgCostUsd),
      usd(h.currentPriceUsd),
      usd(h.valueUsd),
      usd(h.pnlUsd),
      pct(h.pnlPct),
    ]);
    table(rows, ['TICKER', 'SIDE', 'QTY', 'AVG COST', 'PRICE', 'VALUE', 'P&L', 'P&L %']);
  }
  console.log('');
}

// ── agent pnl ─────────────────────────────────────────────────────────────────

async function cmdAgentPnl(id: number): Promise<void> {
  const snaps = await client.agents.pnlHistory(id);
  if (jsonMode) { jsonOut(snaps); return; }
  header(`P&L HISTORY  ›  Agent #${id}`, `${snaps.length} snapshots`);
  if (snaps.length === 0) {
    console.log(D('  No snapshots yet.'));
  } else {
    // Show last 40 snapshots and a simple sparkline trend
    const recent = snaps.slice(-40);
    const first  = recent[0]!.totalValueUsd;
    const last   = recent[recent.length - 1]!.totalValueUsd;
    const diff   = last - first;
    const rows   = recent.map(s => [
      D(ts(s.timestamp)),
      usd(s.totalValueUsd),
    ]);
    table(rows, ['TIME', 'PORTFOLIO VALUE']);
    console.log('');
    console.log(`  ${D('Period change:')}  ${usd(diff)}  ${pct(first !== 0 ? diff / first * 100 : null)}`);
  }
  console.log('');
}

// ── agent pause / resume / mode ───────────────────────────────────────────────

async function cmdPause(id: number): Promise<void> {
  await client.agents.pause(id);
  if (jsonMode) { jsonOut({ ok: true, agentId: id, isPaused: true }); return; }
  console.log(G(`  ✓  Agent #${id} paused.`));
  console.log(D(`     Resume: poenyx agent ${id} resume`));
  console.log('');
}

async function cmdResume(id: number): Promise<void> {
  await client.agents.resume(id);
  if (jsonMode) { jsonOut({ ok: true, agentId: id, isPaused: false }); return; }
  console.log(G(`  ✓  Agent #${id} resumed.`));
  console.log('');
}

async function cmdSetMode(id: number, mode: 'live' | 'dry-run'): Promise<void> {
  await client.agents.setDryRun(id, mode === 'dry-run');
  if (jsonMode) { jsonOut({ ok: true, agentId: id, isDryRun: mode === 'dry-run' }); return; }
  if (mode === 'live') {
    console.log(G(`  ✓  Agent #${id} switched to LIVE mode.`));
    console.log(Y(`  ⚠  Real on-chain swaps will be executed on Robinhood Chain (chainId 4663).`));
    console.log(D(`     Verify USDG balance:  poenyx agent ${id}`));
  } else {
    console.log(G(`  ✓  Agent #${id} switched to DRY-RUN mode.`));
    console.log(D('     Decisions are logged but no swaps are executed.'));
  }
  console.log('');
}

// ── wallet ────────────────────────────────────────────────────────────────────

async function cmdWallet(): Promise<void> {
  const w = await client.wallet.address();
  if (jsonMode) { jsonOut(w); return; }
  header('PLATFORM WALLET', 'Robinhood Chain (chainId 4663)');
  bullet('address', C(w.address));
  console.log('');
  console.log(D('  Fund this address with USDG on Robinhood Chain before enabling LIVE mode.'));
  console.log(D('  Explorer: https://robinhoodchain.blockscout.com'));
  console.log('');
}

// ── register ──────────────────────────────────────────────────────────────────

function printRegisterHelp(): void {
  console.log(`
  ${B('Usage:')}  poenyx register [flags]

  ${B('Required')}
    ${C('--name')} <name>           Agent display name
    ${C('--vault')} <address>       Vault contract address (0x...)
    ${C('--agent')} <address>       Agent wallet address (0x...)
    ${C('--max-trade')} <usd>       Maximum trade size per decision (USD)

  ${B('LLM')}
    ${C('--framework')} <f>         hermes | eliza | custom   (default: custom)
    ${C('--endpoint')} <url>        OpenAI-compatible base URL
                              e.g. http://YOUR_VPS:11434/v1  or  https://api.openai.com/v1
    ${C('--model')} <name>          Model name passed to the LLM
                              e.g. hermes3, gpt-4o-mini, llama-3.3-70b-versatile
    ${C('--key-var')} <VAR>         Name of the server secret holding the API key
                              Leave blank for Ollama / local models
    ${C('--temp')} <n>              Temperature 0.0–2.0  (default: 0.2)
    ${C('--max-tokens')} <n>        Max tokens per LLM call  (default: 2048)

  ${B('Trading')}
    ${C('--watchlist')} <tickers>   Comma-separated tickers to monitor, e.g. AAPL,NVDA,SPY
    ${C('--dry-run')}               Start in DRY-RUN mode — no real swaps  (default)
    ${C('--live')}                  Start in LIVE mode — real on-chain swaps

  ${B('Examples')}
    ${D('# Ollama / Hermes 3 on a VPS')}
    poenyx register \\
      --name "Momentum Bot" --vault 0xVault --agent 0xAgent \\
      --max-trade 50 --framework hermes \\
      --endpoint http://YOUR_VPS:11434/v1 --model hermes3 \\
      --watchlist AAPL,NVDA,TSLA,SPY --dry-run

    ${D('# OpenAI / cloud API')}
    poenyx register \\
      --name "GPT Trader" --vault 0xVault --agent 0xAgent \\
      --max-trade 25 --framework custom \\
      --endpoint https://api.openai.com/v1 --model gpt-4o-mini \\
      --key-var OPENAI_API_KEY --watchlist AAPL,MSFT,NVDA --dry-run

  ${D('Tip: always start with --dry-run and run poenyx diagnose before going LIVE.')}
`);
}

async function cmdRegister(argv: string[]): Promise<void> {
  const flags = parseFlags(argv);

  if (flags['help'] || flags['h']) {
    printRegisterHelp();
    return;
  }

  // Validate required
  const missing: string[] = [];
  if (!flags['name'])       missing.push('--name');
  if (!flags['vault'])      missing.push('--vault');
  if (!flags['agent'])      missing.push('--agent');
  if (!flags['max-trade'])  missing.push('--max-trade');

  if (missing.length > 0) {
    console.error(R(`\n  Missing required flags: ${missing.join(', ')}\n`));
    printRegisterHelp();
    process.exit(1);
  }

  const maxTrade = parseFloat(String(flags['max-trade']));
  if (isNaN(maxTrade) || maxTrade <= 0) {
    console.error(R('  --max-trade must be a positive number (USD).'));
    process.exit(1);
  }

  const vault = String(flags['vault']);
  const agent = String(flags['agent']);
  if (!vault.startsWith('0x') || vault.length < 10) {
    console.error(R('  --vault must be a valid 0x address.'));
    process.exit(1);
  }
  if (!agent.startsWith('0x') || agent.length < 10) {
    console.error(R('  --agent must be a valid 0x address.'));
    process.exit(1);
  }

  const isLive  = flags['live'] === true;
  const isDryRun = !isLive;

  const params: RegisterAgentParams = {
    agentName:     String(flags['name']),
    vaultAddress:  vault,
    agentAddress:  agent,
    maxTradeUsd:   maxTrade,
    isDryRun,
    watchlist:     flags['watchlist']
      ? String(flags['watchlist']).split(',').map(t => t.trim().toUpperCase()).filter(Boolean)
      : undefined,
    framework:     flags['framework'] ? String(flags['framework']) : undefined,
    modelEndpoint: flags['endpoint']  ? String(flags['endpoint'])  : undefined,
    modelName:     flags['model']     ? String(flags['model'])     : undefined,
    apiKeyEnvVar:  flags['key-var']   ? String(flags['key-var'])   : undefined,
    temperature:   flags['temp']      ? parseFloat(String(flags['temp'])) : undefined,
    maxTokens:     flags['max-tokens']? parseInt(String(flags['max-tokens']), 10) : undefined,
  };

  if (!jsonMode) {
    header('REGISTER AGENT', params.agentName);
    bullet('name',       B(params.agentName));
    bullet('vault',      D(params.vaultAddress));
    bullet('agent',      D(params.agentAddress));
    bullet('max trade',  usd(params.maxTradeUsd));
    bullet('mode',       isDryRun ? Y('DRY-RUN') : G('LIVE'));
    if (params.watchlist?.length) bullet('watchlist', D(params.watchlist.join(', ')));
    if (params.modelEndpoint)     bullet('endpoint',  D(params.modelEndpoint));
    if (params.modelName)         bullet('model',     D(params.modelName));
    if (params.apiKeyEnvVar)      bullet('key var',   M(params.apiKeyEnvVar));
    console.log('');
    process.stdout.write('  Registering ...');
  }

  const result = await client.agents.register(params);

  if (jsonMode) { jsonOut(result); return; }

  process.stdout.write('\r' + ' '.repeat(20) + '\r');
  console.log(G(`  ✓  Registered — Agent ID: ${B(String(result.id))}`));
  console.log('');
  console.log('  Next steps:');
  console.log(C(`    poenyx agent ${result.id}`) + D('             — view vault and balances'));
  console.log(C(`    poenyx diagnose --agent ${result.id}`) + D('   — verify everything is configured'));
  console.log(C(`    poenyx agent ${result.id} watch`) + D('        — stream live decisions'));
  if (params.modelEndpoint && params.modelName) {
    console.log(C(`    poenyx test-llm ${params.modelEndpoint} ${params.modelName}`) + D(' — test LLM connectivity'));
  }
  if (isDryRun) {
    console.log(C(`    poenyx agent ${result.id} live`) + D('         — switch to LIVE mode when ready'));
  }
  console.log('');
}

// ── test-llm ──────────────────────────────────────────────────────────────────

function printTestLlmHelp(): void {
  console.log(`
  ${B('Usage:')}  poenyx test-llm <endpoint> <model> [--key-var <VAR>]

  Sends a real test prompt to the given LLM endpoint via the Poenyx API server.
  The API key is resolved server-side — it must already be added as a Poenyx secret.

  ${B('Arguments')}
    ${C('<endpoint>')}       OpenAI-compatible base URL
    ${C('<model>')}          Model name passed in model:

  ${B('Flags')}
    ${C('--key-var')} <VAR>  Name of the server secret holding the API key (blank = no auth)

  ${B('Examples')}
    poenyx test-llm http://YOUR_VPS:11434/v1 hermes3
    poenyx test-llm https://api.openai.com/v1 gpt-4o-mini --key-var OPENAI_API_KEY
    poenyx test-llm https://api.groq.com/openai/v1 llama-3.3-70b-versatile --key-var GROQ_API_KEY
`);
}

async function cmdTestLlm(endpoint: string, model: string, keyVar?: string): Promise<void> {
  if (!jsonMode) {
    header('TEST LLM', `${endpoint}  ›  ${model}`);
    if (keyVar) bullet('api key var', M(keyVar));
    process.stdout.write('  Sending test prompt ...');
  }

  let result: LlmTestResult;
  try {
    result = await client.agents.testLlm({
      endpoint,
      modelName: model,
      apiKeyEnvVar: keyVar,
    });
  } catch (err) {
    if (!jsonMode) {
      process.stdout.write('\r' + ' '.repeat(30) + '\r');
      console.log(R('  ✗  Request to /agents/test-llm failed.'));
      diagnoseNetworkError(err);
    } else {
      jsonOut({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    process.exit(1);
  }

  if (jsonMode) { jsonOut(result); return; }

  process.stdout.write('\r' + ' '.repeat(30) + '\r');

  if (result.ok) {
    console.log(G(`  ✓  Connected — ${result.latencyMs}ms`));
    if (result.reply) {
      console.log(`  Reply:    ${D(`"${result.reply.trim()}"`)}`);
    }
    console.log('');
    console.log(D('  The endpoint is reachable and the model is responding.'));
    console.log(D('  You can use this endpoint in: poenyx register --endpoint <url> --model <model>'));
  } else {
    console.log(R(`  ✗  Failed — ${result.error}`));
    console.log('');
    diagnoseLlmError(result.error ?? '', keyVar);
  }
  console.log('');
}

// ── diagnose ──────────────────────────────────────────────────────────────────

async function cmdDiagnose(flags: Record<string, string | boolean>): Promise<void> {
  const agentIdFilter = flags['agent'] ? parseInt(String(flags['agent']), 10) : undefined;

  const results: Record<string, unknown> = {};

  if (!jsonMode) {
    console.log('');
    console.log(`  ${B('POENYX DIAGNOSTICS')}${agentIdFilter != null ? D(`  ·  agent #${agentIdFilter}`) : ''}`);
    console.log(`  ${D('─'.repeat(62))}`);
    console.log('');
  }

  // 1 ── API health
  if (!jsonMode) process.stdout.write('  API health          ');
  let apiOk = false;
  try {
    const h = await client.health();
    apiOk = h.status === 'ok';
    results['api'] = { ok: apiOk, status: h.status };
    if (!jsonMode) console.log(apiOk ? G('✓  ok') : Y(`⚠  ${h.status}`));
  } catch (err) {
    results['api'] = { ok: false, error: err instanceof Error ? err.message : String(err) };
    if (!jsonMode) {
      console.log(R('✗  unreachable'));
      diagnoseNetworkError(err);
    }
  }

  if (!apiOk) {
    if (jsonMode) jsonOut(results);
    return;
  }

  // 2 ── Oracle prices
  if (!jsonMode) process.stdout.write('  Oracle prices       ');
  const oracleResult: Record<string, unknown> = {};
  try {
    const tickers = await client.market.tickers();
    const now     = Date.now();
    const paused  = tickers.filter(t => t.oraclePaused);
    const stale   = tickers.filter(t => {
      if (!t.updatedAt) return true;
      return (now - new Date(t.updatedAt).getTime()) > 3 * 60 * 1000;
    });
    const live    = tickers.length - paused.length;

    oracleResult['total']  = tickers.length;
    oracleResult['live']   = live;
    oracleResult['paused'] = paused.map(t => t.ticker);
    oracleResult['stale']  = stale.map(t => t.ticker);
    results['oracle'] = oracleResult;

    if (!jsonMode) {
      if (paused.length === 0 && stale.length === 0) {
        console.log(G(`✓  ${tickers.length} tickers live`));
      } else {
        const parts: string[] = [];
        if (paused.length) parts.push(R(`${paused.length} paused`));
        if (stale.length)  parts.push(Y(`${stale.length} stale`));
        console.log(`⚠  ${tickers.length} total · ${parts.join(' · ')}`);
        if (paused.length) {
          const names = paused.slice(0, 8).map(t => t.ticker).join(', ');
          console.log(D(`     Paused: ${names}${paused.length > 8 ? ` +${paused.length - 8} more` : ''}`));
        }
        if (stale.length) {
          const names = stale.slice(0, 8).map(t => t.ticker).join(', ');
          console.log(D(`     Stale:  ${names}${stale.length > 8 ? ` +${stale.length - 8} more` : ''}`));
        }
      }
    }
  } catch (err) {
    oracleResult['error'] = err instanceof Error ? err.message : String(err);
    results['oracle'] = oracleResult;
    if (!jsonMode) console.log(R(`✗  ${err instanceof Error ? err.message : 'failed'}`));
  }

  // 3 ── Agents
  let agentIds: number[] = [];
  if (agentIdFilter != null) {
    agentIds = [agentIdFilter];
  } else {
    try {
      const list = await client.agents.list();
      agentIds   = list.map(a => a.id);
    } catch { /* skip */ }
  }

  const agentResults: Record<string, unknown>[] = [];

  for (const id of agentIds) {
    const ar: Record<string, unknown> = { id };

    if (!jsonMode) {
      console.log('');
      console.log(`  ${B(`Agent #${id}`)}`);
    }

    let vault: VaultSummary | null = null;
    try {
      vault = await client.agents.vault(id);
    } catch (err) {
      ar['error'] = err instanceof Error ? err.message : String(err);
      if (!jsonMode) console.log(R(`    ✗  vault fetch failed: ${ar['error']}`));
      agentResults.push(ar);
      continue;
    }

    ar['name']          = vault.agentName;
    ar['mode']          = vault.isDryRun ? 'DRY-RUN' : 'LIVE';
    ar['paused']        = vault.isPaused;
    ar['usdgBalance']   = vault.usdgBalance;
    ar['totalValueUsd'] = vault.totalValueUsd;
    ar['modelEndpoint'] = vault.modelEndpoint;
    ar['modelName']     = vault.modelName;

    if (!jsonMode) {
      const modeLabel  = vault.isDryRun ? Y('DRY-RUN') : G('LIVE');
      const statLabel  = vault.isPaused ? R('paused') : G('running');
      console.log(`    mode         ${modeLabel}   status  ${statLabel}`);
      console.log(`    USDG         ${usd(vault.usdgBalance)}${!vault.isDryRun && vault.usdgBalance < 10 ? Y('  ⚠ low') : ''}`);
      console.log(`    value        ${usd(vault.totalValueUsd)}`);
    }

    // LLM check
    const hasEndpoint = !!vault.modelEndpoint;
    const hasModel    = !!vault.modelName;
    ar['llm'] = { hasEndpoint, hasModel };

    if (!jsonMode) {
      if (!hasEndpoint || !hasModel) {
        console.log(R(`    LLM          ✗  not fully configured`));
        if (!hasEndpoint) console.log(Y(`    → endpoint missing — set it at poenyx.com/app/${id}/settings`));
        if (!hasModel)    console.log(Y(`    → model name missing`));
      } else {
        console.log(G(`    LLM          ✓  ${vault.modelEndpoint}  ›  ${vault.modelName}`));
      }

      // LIVE + low balance warning
      if (!vault.isDryRun && vault.usdgBalance < 10) {
        console.log(Y(`    ⚠  LIVE mode with low USDG — fund the vault before the next tick.`));
        console.log(D(`       Wallet: poenyx wallet`));
      }
    }

    agentResults.push(ar);
  }

  results['agents'] = agentResults;

  if (!jsonMode) {
    console.log('');
    // Summary
    const issues: string[] = [];
    for (const ar of agentResults) {
      const llm = ar['llm'] as { hasEndpoint: boolean; hasModel: boolean } | undefined;
      if (ar['error'])                        issues.push(`Agent #${ar['id']}: vault fetch failed`);
      else if (!llm?.hasEndpoint)             issues.push(`Agent #${ar['id']}: LLM endpoint not set`);
      else if (!llm?.hasModel)                issues.push(`Agent #${ar['id']}: model name not set`);
      else if (!ar['isDryRun'] && (ar['usdgBalance'] as number) < 10)
                                              issues.push(`Agent #${ar['id']}: LIVE mode, low USDG`);
    }
    if (issues.length === 0) {
      console.log(G('  ✓  All checks passed.'));
    } else {
      console.log(Y(`  ⚠  ${issues.length} issue${issues.length > 1 ? 's' : ''} found:`));
      for (const i of issues) console.log(D(`     · ${i}`));
    }
    console.log('');
  } else {
    jsonOut(results);
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// HELP
// ═══════════════════════════════════════════════════════════════════════════════

function printHelp(): void {
  console.log(`
  ${B('poenyx')} ${D('v' + VERSION)} — Autonomous on-chain trading platform CLI
  ${D('https://poenyx.com  ·  npm: poenyx-sdk')}

  ${B('Usage')}
    poenyx <command> [args] [flags]

  ${B('Market')}
    ${C('health')}                              Check API reachability
    ${C('market')} [ticker]                     Oracle prices — all tickers or one detail
    ${C('market')} ${D('[--sort price|change|sector|name]')}
    ${C('market')} ${D('[--stale]')}                  Show only stale/paused oracle feeds

  ${B('Agents')}
    ${C('agents')}                              List all registered agents
    ${C('agent')} <id>                          Vault summary (balance, mode, P&L)
    ${C('agent')} <id> ${C('config')}                  Full config (LLM endpoint, model, watchlist)
    ${C('agent')} <id> ${C('log')} ${D('[--limit N]')}          Decision and trade log
    ${C('agent')} <id> ${C('watch')} ${D('[--interval N]')}       Stream log in real time (default: 4 s)
    ${C('agent')} <id> ${C('holdings')}               Open positions
    ${C('agent')} <id> ${C('pnl')}                    Portfolio P&L history
    ${C('agent')} <id> ${C('pause')}                  Pause agent execution
    ${C('agent')} <id> ${C('resume')}                 Resume agent execution
    ${C('agent')} <id> ${C('live')}                   Switch to LIVE mode (real on-chain swaps)
    ${C('agent')} <id> ${C('dry-run')}                Switch to DRY-RUN mode (log only)

  ${B('Setup')}
    ${C('register')} ${D('[flags]')}                  Register a new agent  (--help for flags)
    ${C('test-llm')} <endpoint> <model>         Test an LLM endpoint via the Poenyx server
               ${D('[--key-var <VAR>]')}
    ${C('diagnose')} ${D('[--agent <id>]')}            Full platform health check
    ${C('wallet')}                              Platform signing wallet address

  ${B('Global Flags')}
    ${C('--json')}                              Output raw JSON (pipe-friendly)
    ${C('--version')} / ${C('-V')}                  Print version

  ${B('Environment')}
    ${D('POENYX_API_URL')}    Override API base URL  (default: https://api.poenyx.com/api)

  ${B('Examples')}
    poenyx health
    poenyx market AAPL
    poenyx market --sort change
    poenyx agents
    poenyx agent 1
    poenyx agent 1 config
    poenyx agent 1 log --limit 50
    poenyx agent 1 watch --interval 3
    poenyx register --help
    poenyx test-llm http://VPS:11434/v1 hermes3
    poenyx diagnose
    poenyx agent 1 live
`);
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN
// ═══════════════════════════════════════════════════════════════════════════════

async function main(): Promise<void> {
  const rawArgv = process.argv.slice(2);

  // Strip --json early (global flag)
  const argv = rawArgv.filter(a => a !== '--json');
  jsonMode   = rawArgv.includes('--json');

  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    printHelp();
    return;
  }

  if (argv[0] === '--version' || argv[0] === '-V') {
    console.log(VERSION);
    return;
  }

  const cmd = argv[0]!;

  try {
    // ── top-level commands ──────────────────────────────────────────────────
    if (cmd === 'health') {
      return await cmdHealth();
    }

    if (cmd === 'market') {
      const flags = parseFlags(argv.slice(1));
      const ticker = argv[1] && !argv[1].startsWith('--') ? argv[1] : undefined;
      return await cmdMarket(ticker, flags);
    }

    if (cmd === 'agents') {
      return await cmdAgentsList();
    }

    if (cmd === 'wallet') {
      return await cmdWallet();
    }

    if (cmd === 'register') {
      return await cmdRegister(argv.slice(1));
    }

    if (cmd === 'test-llm') {
      const endpoint = argv[1];
      const model    = argv[2];
      if (!endpoint || !model || endpoint.startsWith('--') || model.startsWith('--')) {
        printTestLlmHelp();
        process.exit(1);
      }
      const flags  = parseFlags(argv.slice(1));
      const keyVar = flags['key-var'] ? String(flags['key-var']) : undefined;
      return await cmdTestLlm(endpoint, model, keyVar);
    }

    if (cmd === 'diagnose') {
      const flags = parseFlags(argv.slice(1));
      return await cmdDiagnose(flags);
    }

    // ── agent subcommands ───────────────────────────────────────────────────
    if (cmd === 'agent') {
      const idStr = argv[1];
      if (!idStr || !/^\d+$/.test(idStr)) {
        console.error(R('\n  Error: expected a numeric agent ID.'));
        console.error(D('  Usage: poenyx agent <id> [subcommand]\n'));
        process.exit(1);
      }
      const id  = parseInt(idStr, 10);
      const sub = argv[2];

      if (!sub)              return await cmdAgentVault(id);
      if (sub === 'config')  return await cmdAgentConfig(id);
      if (sub === 'holdings')return await cmdAgentHoldings(id);
      if (sub === 'pnl')     return await cmdAgentPnl(id);
      if (sub === 'pause')   return await cmdPause(id);
      if (sub === 'resume')  return await cmdResume(id);
      if (sub === 'live')    return await cmdSetMode(id, 'live');
      if (sub === 'dry-run') return await cmdSetMode(id, 'dry-run');

      if (sub === 'log') {
        const flags   = parseFlags(argv.slice(2));
        const limit   = flags['limit'] ? parseInt(String(flags['limit']), 10) : 30;
        return await cmdAgentLog(id, limit);
      }

      if (sub === 'watch') {
        const flags    = parseFlags(argv.slice(2));
        const interval = flags['interval'] ? parseInt(String(flags['interval']), 10) * 1000 : 4000;
        return await cmdAgentWatch(id, interval);
      }

      console.error(R(`\n  Unknown subcommand: "${sub}"`));
      console.error(D('  Run: poenyx --help\n'));
      process.exit(1);
    }

    console.error(R(`\n  Unknown command: "${cmd}"`));
    console.error(D('  Run: poenyx --help\n'));
    process.exit(1);

  } catch (err: unknown) {
    if (err instanceof PoeynxError) {
      if (jsonMode) {
        jsonOut({ error: err.message, status: err.status, data: err.data });
      } else {
        console.error(`\n  ${R(`Error ${err.status}:`)} ${err.message}`);
        if (err.status === 0) diagnoseNetworkError(err);
        if (err.status === 401) console.error(D('  Check POENYX_API_KEY if this endpoint requires authentication.'));
        if (err.status === 404) console.error(D('  The requested resource was not found — check the agent ID.'));
      }
    } else if (err instanceof Error) {
      if (jsonMode) {
        jsonOut({ error: err.message });
      } else {
        console.error(`\n  ${R('Error:')} ${err.message}`);
        diagnoseNetworkError(err);
      }
    } else {
      if (!jsonMode) console.error(R('  An unexpected error occurred.'));
    }
    process.exit(1);
  }
}

main();
