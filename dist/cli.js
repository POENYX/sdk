#!/usr/bin/env node
/**
 * poenyx — CLI for the Poenyx autonomous on-chain trading platform.
 * Talks directly to https://api.poenyx.com/api (or POENYX_API_URL).
 */
import { PoeynxClient, PoeynxError } from './client.js';
// ── ANSI helpers ──────────────────────────────────────────────────────────────
const isTTY = process.stdout.isTTY;
const c = {
    reset: isTTY ? '\x1b[0m' : '',
    bold: isTTY ? '\x1b[1m' : '',
    dim: isTTY ? '\x1b[2m' : '',
    green: isTTY ? '\x1b[32m' : '',
    yellow: isTTY ? '\x1b[33m' : '',
    cyan: isTTY ? '\x1b[36m' : '',
    red: isTTY ? '\x1b[31m' : '',
    magenta: isTTY ? '\x1b[35m' : '',
    blue: isTTY ? '\x1b[34m' : '',
};
const G = (s) => `${c.green}${s}${c.reset}`;
const Y = (s) => `${c.yellow}${s}${c.reset}`;
const R = (s) => `${c.red}${s}${c.reset}`;
const C = (s) => `${c.cyan}${s}${c.reset}`;
const B = (s) => `${c.bold}${s}${c.reset}`;
const D = (s) => `${c.dim}${s}${c.reset}`;
// ── Formatting utilities ──────────────────────────────────────────────────────
const usd = (n) => n == null ? D('—') : (n >= 0 ? G : R)(`$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const pct = (n) => n == null ? D('—') : (n >= 0 ? G : R)(`${n >= 0 ? '+' : ''}${n.toFixed(2)}%`);
const ts = (s) => {
    const d = new Date(s);
    return `${d.toLocaleDateString('en-US', { month: 'short', day: '2-digit' })} ${d.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
};
function pad(s, w, left = false) {
    const len = s.replace(/\x1b\[[0-9;]*m/g, '').length;
    const pad = Math.max(0, w - len);
    return left ? ' '.repeat(pad) + s : s + ' '.repeat(pad);
}
function table(rows, headers) {
    const all = headers ? [headers, ...rows] : rows;
    const cols = Math.max(...all.map(r => r.length));
    const widths = [];
    for (let i = 0; i < cols; i++) {
        widths[i] = Math.max(...all.map(r => (r[i] ?? '').replace(/\x1b\[[0-9;]*m/g, '').length));
    }
    const sep = widths.map(w => '─'.repeat(w + 2)).join('┬');
    if (headers) {
        const hLine = headers.map((h, i) => ' ' + pad(B(h), widths[i] + B('').length)).join(D('│'));
        console.log(hLine);
        console.log(D('┼' + sep + '┼'));
    }
    for (const row of rows) {
        console.log(row.map((c, i) => ' ' + pad(c, widths[i] + (c.replace(/\x1b\[[0-9;]*m/g, '').length - c.replace(/\x1b\[[0-9;]*m/g, '').length || 0))).join(D('│')));
    }
}
function header(title, sub) {
    console.log('');
    console.log(`  ${B(title)}${sub ? D(`  ·  ${sub}`) : ''}`);
    console.log(`  ${D('─'.repeat(60))}`);
}
function logEntry(e) {
    const typeColor = {
        TRADE: G, REFUSE: R, HOLD: Y, ERROR: R, INFO: C,
    };
    const col = typeColor[e.type] ?? ((s) => s);
    const typePad = pad(col(e.type), 6);
    const time = D(ts(e.timestamp));
    const ticker = e.ticker ? B(pad(e.ticker, 5)) : D(pad('—', 5));
    const amount = e.amount ? Y(`$${e.amount.toFixed(2)}`) : D('       ');
    const reason = e.refusedReason ? D(` ← ${e.refusedReason}`) : '';
    const hash = e.txHash ? D(` tx:${e.txHash.slice(0, 10)}…`) : '';
    console.log(`  ${time}  ${typePad}  ${ticker}  ${amount}  ${D(e.message.slice(0, 55))}${reason}${hash}`);
}
// ── Client factory ────────────────────────────────────────────────────────────
const client = new PoeynxClient();
// ── Command handlers ──────────────────────────────────────────────────────────
async function cmdHealth() {
    const h = await client.health();
    header('HEALTH CHECK', 'api.poenyx.com');
    console.log(`  Status:  ${h.status === 'ok' ? G('✓ ok') : R(h.status)}`);
    console.log('');
}
async function cmdMarket(filterTicker) {
    const tickers = await client.market.tickers();
    const list = filterTicker
        ? tickers.filter(t => t.ticker.toUpperCase() === filterTicker.toUpperCase())
        : tickers;
    if (list.length === 0) {
        console.log(R(`  Ticker "${filterTicker}" not found.`));
        process.exit(1);
    }
    header('MARKET', `${list.length} tickers · Robinhood Chain`);
    if (filterTicker && list.length === 1) {
        const t = list[0];
        const chg = t.pricePrevClose ? ((t.priceUsd - t.pricePrevClose) / t.pricePrevClose * 100) : null;
        console.log(`  ${B(t.ticker)}  ${t.company}`);
        console.log(`  Price:    ${Y(`$${t.priceUsd.toFixed(4)}`)}`);
        console.log(`  Change:   ${pct(chg)}`);
        console.log(`  Sector:   ${D(t.sector)}`);
        console.log(`  Exchange: ${D(t.exchange)}`);
        console.log(`  Oracle:   ${t.oraclePaused ? R('paused') : G('live')}`);
        console.log(`  Token:    ${D(t.tokenAddress ?? '—')}`);
        console.log(`  Updated:  ${D(t.updatedAt ? ts(t.updatedAt) : '—')}`);
    }
    else {
        const rows = list.map(t => {
            const chg = t.pricePrevClose ? ((t.priceUsd - t.pricePrevClose) / t.pricePrevClose * 100) : null;
            return [
                B(t.ticker),
                D(t.company.slice(0, 28)),
                Y(`$${t.priceUsd.toFixed(4)}`),
                pct(chg),
                t.oraclePaused ? R('paused') : G('live'),
                D(t.sector.slice(0, 24)),
            ];
        });
        table(rows, ['TICKER', 'COMPANY', 'PRICE', 'CHANGE', 'ORACLE', 'SECTOR']);
    }
    console.log('');
}
async function cmdAgentsList() {
    const agents = await client.agents.list();
    if (agents.length === 0) {
        header('AGENTS', 'none registered');
        console.log(D('  No agents registered. Run: poenyx register --help'));
        console.log('');
        return;
    }
    header('AGENTS', `${agents.length} registered`);
    const rows = agents.map(a => [
        B(String(a.id)),
        a.agentName ?? D('unnamed'),
        a.isDryRun ? Y('DRY-RUN') : G('LIVE'),
        a.isPaused ? R('paused') : G('running'),
        usd(a.totalValueUsd),
        D(String(a.tradeCount)),
    ]);
    table(rows, ['ID', 'NAME', 'MODE', 'STATUS', 'VALUE', 'TRADES']);
    console.log('');
}
async function cmdAgentVault(id) {
    const v = await client.agents.vault(id);
    header(`AGENT #${id}`, v.agentName ?? 'unnamed');
    console.log(`  Status:        ${v.isPaused ? R('paused') : G('running')}`);
    console.log(`  Mode:          ${v.isDryRun ? Y('DRY-RUN') : G('LIVE')}`);
    console.log(`  Total value:   ${usd(v.totalValueUsd)}`);
    console.log(`  USDG balance:  ${usd(v.usdgBalance)}`);
    console.log(`  Trades:        ${D(`${v.tradeCount} executed · ${v.tradesRefused} refused`)}`);
    console.log(`  Max per trade: ${usd(v.maxTradeUsd)}`);
    console.log(`  LLM endpoint:  ${D(v.modelEndpoint ?? '—')}`);
    console.log(`  Model:         ${D(v.modelName ?? '—')}`);
    console.log(`  Watchlist:     ${D((v.watchlist ?? []).join(', ') || '—')}`);
    console.log(`  Agent wallet:  ${D(v.agentAddress)}`);
    console.log('');
}
async function cmdAgentLog(id, limit) {
    const logs = await client.agents.log(id, { limit });
    const name = logs[0]?.agentId != null ? `Agent #${id}` : `Agent #${id}`;
    header(`LOG  ›  ${name}`, `last ${limit} entries`);
    if (logs.length === 0) {
        console.log(D('  No log entries yet.'));
    }
    else {
        for (const e of logs)
            logEntry(e);
    }
    console.log('');
}
async function cmdAgentHoldings(id) {
    const holdings = await client.agents.holdings(id);
    header(`HOLDINGS  ›  Agent #${id}`, `${holdings.length} open positions`);
    if (holdings.length === 0) {
        console.log(D('  No open positions.'));
    }
    else {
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
async function cmdAgentPnl(id) {
    const snaps = await client.agents.pnlHistory(id);
    header(`P&L HISTORY  ›  Agent #${id}`, `${snaps.length} snapshots`);
    if (snaps.length === 0) {
        console.log(D('  No snapshots yet.'));
    }
    else {
        const rows = snaps.slice(-30).map(s => [
            D(ts(s.timestamp)),
            usd(s.totalValueUsd),
        ]);
        table(rows, ['TIME', 'PORTFOLIO VALUE']);
    }
    console.log('');
}
async function cmdWallet() {
    const w = await client.wallet.address();
    header('PLATFORM WALLET', 'Robinhood Chain');
    console.log(`  Address: ${C(w.address)}`);
    console.log(`  Fund with USDG (chainId 4663) before enabling LIVE mode.`);
    console.log('');
}
async function cmdPause(id) {
    await client.agents.pause(id);
    console.log(G(`  ✓ Agent #${id} paused.`));
}
async function cmdResume(id) {
    await client.agents.resume(id);
    console.log(G(`  ✓ Agent #${id} resumed.`));
}
async function cmdSetMode(id, mode) {
    await client.agents.setDryRun(id, mode === 'dry-run');
    console.log(G(`  ✓ Agent #${id} switched to ${mode.toUpperCase()} mode.`));
}
// ── Help ──────────────────────────────────────────────────────────────────────
function printHelp() {
    console.log(`
  ${B('poenyx')} — Autonomous on-chain trading platform CLI
  ${D('https://poenyx.com  ·  api.poenyx.com')}

  ${B('Usage')}
    poenyx <command> [args]

  ${B('Commands')}
    ${C('health')}                        Check API health
    ${C('market')} [ticker]               List oracle prices (or detail one ticker)
    ${C('agents')}                        List all registered agents
    ${C('agent')} <id>                    Show agent vault summary
    ${C('agent')} <id> ${C('log')} [--limit N]    Decision and trade log (default: 30)
    ${C('agent')} <id> ${C('holdings')}           Open positions
    ${C('agent')} <id> ${C('pnl')}                Portfolio P&L history
    ${C('agent')} <id> ${C('pause')}              Pause agent execution
    ${C('agent')} <id> ${C('resume')}             Resume agent execution
    ${C('agent')} <id> ${C('live')}               Switch to LIVE mode (real on-chain trades)
    ${C('agent')} <id> ${C('dry-run')}            Switch to DRY-RUN mode (log only)
    ${C('wallet')}                        Show platform signing wallet address

  ${B('Configuration')}
    ${D('POENYX_API_URL')}  Override API base URL (default: https://api.poenyx.com/api)

  ${B('Examples')}
    poenyx health
    poenyx market AAPL
    poenyx agents
    poenyx agent 1
    poenyx agent 1 log --limit 50
    poenyx agent 1 live
`);
}
// ── Argument parser ───────────────────────────────────────────────────────────
async function main() {
    const argv = process.argv.slice(2);
    if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
        printHelp();
        return;
    }
    const cmd = argv[0];
    try {
        if (cmd === 'health') {
            return await cmdHealth();
        }
        if (cmd === 'market') {
            return await cmdMarket(argv[1]);
        }
        if (cmd === 'agents') {
            return await cmdAgentsList();
        }
        if (cmd === 'wallet') {
            return await cmdWallet();
        }
        if (cmd === 'agent') {
            const idStr = argv[1];
            if (!idStr || !/^\d+$/.test(idStr)) {
                console.error(R('  Error: agent ID must be a number. Usage: poenyx agent <id> [subcommand]'));
                process.exit(1);
            }
            const id = parseInt(idStr, 10);
            const sub = argv[2];
            if (!sub)
                return await cmdAgentVault(id);
            if (sub === 'log') {
                const limitIdx = argv.indexOf('--limit');
                const limit = limitIdx >= 0 && argv[limitIdx + 1] ? parseInt(argv[limitIdx + 1], 10) : 30;
                return await cmdAgentLog(id, limit);
            }
            if (sub === 'holdings')
                return await cmdAgentHoldings(id);
            if (sub === 'pnl')
                return await cmdAgentPnl(id);
            if (sub === 'pause')
                return await cmdPause(id);
            if (sub === 'resume')
                return await cmdResume(id);
            if (sub === 'live')
                return await cmdSetMode(id, 'live');
            if (sub === 'dry-run')
                return await cmdSetMode(id, 'dry-run');
            console.error(R(`  Unknown subcommand: ${sub}`));
            printHelp();
            process.exit(1);
        }
        console.error(R(`  Unknown command: ${cmd}`));
        printHelp();
        process.exit(1);
    }
    catch (err) {
        if (err instanceof PoeynxError) {
            console.error(`\n  ${R(`API error ${err.status}:`)} ${err.message}\n`);
        }
        else if (err instanceof Error) {
            console.error(`\n  ${R('Error:')} ${err.message}\n`);
        }
        else {
            console.error(R('  An unexpected error occurred.'));
        }
        process.exit(1);
    }
}
main();
//# sourceMappingURL=cli.js.map