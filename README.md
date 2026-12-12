# SidraFlashArbV3 — Sidra Chain Flash-Swap Arbitrage Aggregator

Atomic Uniswap V3 / Pinetswap V3 flash-swap arbitrage contract on **Sidra Chain** (`chainId: 97453`).  
Borrows a token leg from a `WSDA` V3 pool (`poolBuy`) with **0% extra flash-loan fee** (only the standard V3 pool swap fee applies), splits the exit across 1 to 4 parallel V3 routes (`sellPaths` + `splitBps` summing to `10000`), repays `poolBuy` in `WSDA`, and transfers 100% of net `WSDA` profit to `profitRecipient`.

---

## Deployed Contract (Sidra Chain Mainnet)

| Field | Value |
|---|---|
| **Network** | Sidra Chain (`chainId: 97453`) |
| **RPC URL** | `https://node.sidrachain.com` |
| **Contract (`SidraFlashArbV3`)** | [`0x987Ec4E532A8f3A8FB6629DC1D92379d243a0E6a`](https://ledger.sidrachain.com/address/0x987Ec4E532A8f3A8FB6629DC1D92379d243a0E6a) |
| **Deploy Tx** | [`0xc58a8888a6c6a78941b1376ecf0d609b066d2404baef569670d7555e80b326ca`](https://ledger.sidrachain.com/tx/0xc58a8888a6c6a78941b1376ecf0d609b066d2404baef569670d7555e80b326ca) |
| **Owner / Deployer** | `0x9370cEc160F8782aB1f1C90431aaeD0046F82Baa` |
| **WSDA (Wrapped SDA)** | `0xE4095a910209D7BE03B55D02F40d4554B1666182` |
| **Pinetswap V3 SwapRouter** | `0x35cAC72Db00e8dAC0e4f7F8A0F53D339E0cC23fb` |
| **Pinetswap V3 Factory** | `0xCFE41fb5dA87916D84E7F22889087b4Ff7163cDE` |
| **Compiler** | `solc 0.8.28`, `evmVersion: paris`, `viaIR: true`, optimizer `200` runs (`6,207` bytes runtime) |

---

## Project Structure

- `flashloan.sol` — Audited `SidraFlashArbV3` Solidity smart contract
- `compile.js` — Compiles `flashloan.sol` (`evmVersion: paris`, `viaIR: true`) into `artifacts/SidraFlashArbV3.json`
- `deploy.js` — Checks wallet/RPC, estimates gas, and deploys `SidraFlashArbV3` to Sidra Chain
- `run.js` — Simulates (`staticCall`) and executes single-path (`arb`), split-route (`split`), and caller management (`set-caller`) transactions
- `scanner.js` — One-shot full scan across all Pinetswap V3 pools with optional `--broadcast`
- `bot.js` — Continuous automated arbitrage bot with tick-spread pre-filtering, `staticCall` simulation, profit guard, and `bot.log` output
- `loadEnv.js` — Zero-dependency `.env` loader imported automatically by all scripts
- `artifacts/SidraFlashArbV3.json` — Compiled ABI and bytecode
- `.env.example` — Environment template (copy to `.env` and fill in `PRIVATE_KEY`)
- `.env` — Local private key & config (gitignored, never commit)

---

## Prerequisites

1. Node.js installed (`npm install` installs `solc@0.8.28` and `ethers@6`).
2. Copy `.env.example` to `.env` and set `PRIVATE_KEY=0x...` (all scripts load `.env` automatically via `loadEnv.js`).
3. Native **SDA** in the wallet for gas (no `WSDA` balance is required to run flash-swaps).

---

## How to Compile

```powershell
cd c:\Users\janla\ETH
node compile.js
```

> **Note:** `viaIR: true` is required to avoid `Stack too deep` in `_execute()`, and `evmVersion: "paris"` ensures compatibility with Sidra Chain.

---

## How to Deploy

1. **Check RPC and deployer balance:**
   ```powershell
   node deploy.js --check
   ```

2. **Dry-run (estimate gas, no tx sent):**
   ```powershell
   node deploy.js 0xE4095a910209D7BE03B55D02F40d4554B1666182 0x35cAC72Db00e8dAC0e4f7F8A0F53D339E0cC23fb
   ```

3. **Broadcast deployment to Sidra Chain:**
   ```powershell
   node deploy.js 0xE4095a910209D7BE03B55D02F40d4554B1666182 0x35cAC72Db00e8dAC0e4f7F8A0F53D339E0cC23fb --broadcast
   ```

   Optional 3rd argument for extra initial callers (comma-separated):
   ```powershell
   node deploy.js 0xE4095a910209D7BE03B55D02F40d4554B1666182 0x35cAC72Db00e8dAC0e4f7F8A0F53D339E0cC23fb "0xCaller1,0xCaller2" --broadcast
   ```

---

## How to Run Flash-Swap Arbitrage

`run.js` **always simulates first with `staticCall`** (0 gas spent). Pass `--broadcast` only when you want to execute on-chain.

### 1. Single-Path Arbitrage (`executeFlashArb`)

```powershell
# Simulate (dry run)
node run.js arb <poolBuy> <wsdaAmount> <sellRoute> [minProfitWsda] [profitRecipient]

# Example: borrow 10 WSDA worth of token from poolBuy, exit via 0.30% (3000) pool, min profit 0.01 WSDA
node run.js arb 0xPoolBuyAddress 10 3000 0.01

# Multi-hop exit: tokenBorrowed --(0.05%)--> 0xMidToken --(0.30%)--> WSDA
node run.js arb 0xPoolBuyAddress 10 "500,0xMidToken,3000" 0.01

# Execute on-chain
node run.js arb 0xPoolBuyAddress 10 3000 0.01 --broadcast
```

### 2. Split-Route Arbitrage (`executeSplitFlashArb`, 1–4 Legs)

Splits borrowed tokens across multiple parallel V3 paths (`splitBps` must sum to `10000`):

```powershell
# Simulate: 60% via 0.05% pool (500), 40% via 0.30% pool (3000)
node run.js split 0xPoolBuyAddress 50 "500;3000" 6000,4000 0.05

# Execute on-chain
node run.js split 0xPoolBuyAddress 50 "500;3000" 6000,4000 0.05 --broadcast
```

### 3. Manage Authorized Callers (Owner Only)

```powershell
# Authorize a bot wallet
node run.js set-caller 0xBotWalletAddress true --broadcast

# Revoke a bot wallet
node run.js set-caller 0xBotWalletAddress false --broadcast
```

### 4. Automated Continuous Bot (`bot.js`)

Runs continuously, pre-filtering Pinetswap V3 pool spreads every 15 seconds, simulating via `staticCall`, and broadcasting only when expected profit exceeds `MIN_PROFIT_WSDA` (configured in `.env`, default `0.002 WSDA`):

```powershell
# Live auto-execution
node bot.js

# Dry-run monitoring (no transactions sent)
node bot.js --dry-run

# Watch live logs
Get-Content c:\Users\janla\ETH\bot.log -Wait -Tail 20
```

#### Local 24/7 Automation Options (Windows)

**Option A — PM2 (background + auto-restart on crash):**
```powershell
npm install -g pm2
cd c:\Users\janla\ETH
pm2 start bot.js --name sidra-arb
pm2 logs sidra-arb
```

**Option B — Windows Task Scheduler (auto-start on login, no terminal window):**
```powershell
$action   = New-ScheduledTaskAction -Execute "node.exe" -Argument "c:\Users\janla\ETH\bot.js" -WorkingDirectory "c:\Users\janla\ETH"
$trigger  = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Days 365)
Register-ScheduledTask -TaskName "SidraFlashArbBot" -Action $action -Trigger $trigger -Settings $settings -Force
```

Manage the scheduled task:
```powershell
Start-ScheduledTask -TaskName "SidraFlashArbBot"
Stop-ScheduledTask -TaskName "SidraFlashArbBot"
Unregister-ScheduledTask -TaskName "SidraFlashArbBot"
```

### Target a Different Contract Address

```powershell
$env:ARB_CONTRACT = "0xYourOtherDeployment"
node run.js arb 0xPoolBuyAddress 10 3000 0.01
```

---

## Security Audit Hardening Applied

The deployed bytecode includes the following security fixes applied to `flashloan.sol`:

1. **Bounds & Sign Validation (`F-01`):** Enforces `wsdaAmountIn <= uint256(type(int256).max)` and validates `owedDelta > 0 && receivedDelta < 0` in `uniswapV3SwapCallback` before casting to `uint256`.
2. **Actual Balance Profit Accounting (`F-02`):** Computes `totalWsdaOut` from actual `IERC20(WSDA).balanceOf(address(this))` delta before/after the swap loop rather than trusting `exactInput` return values.
3. **Safe ERC20 Approve & Transfer (`F-03`):** Resets allowance to `0` before and after approving `ROUTER` (handles USDT-style tokens and eliminates residual allowance), and uses `_safeTransfer` for repayments, profit payouts, and `rescueTokens`.
4. **Recipient Guard (`F-04`):** Rejects `profitRecipient == poolBuy` and `profitRecipient == address(this)` to prevent inflated profit checks or self-transfer reverts.
5. **Accurate Caller Event (`F-05`):** Emits `msg.sender` (passed via `CallbackData.caller`) instead of `tx.origin`.

---

## Common Revert Reasons

| Revert | Meaning |
|---|---|
| `ONLY_AUTHORIZED` | Calling wallet is neither `owner` nor whitelisted via `setCaller`. |
| `POOL_NOT_WSDA` | `poolBuy` does not have `WSDA` as `token0` or `token1`. |
| `NOT_PROFITABLE` | Total `WSDA` returned from exit swaps `< wsdaOwed + minProfit`. |
| `INSUFFICIENT_PROFIT` | Recipient's actual `WSDA` balance increased by less than `minProfit`. |
| `BPS_NOT_10000` | `splitBps` values do not sum to exactly `10000`. |
| `BAD_RECIPIENT` | `profitRecipient` was set to `poolBuy` or the arb contract itself. |
