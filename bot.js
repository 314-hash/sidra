require("./loadEnv");
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const RPC_URL = process.env.SIDRA_RPC_URL || "https://node.sidrachain.com";
const CONTRACT_ADDRESS =
  process.env.ARB_CONTRACT || "0x987Ec4E532A8f3A8FB6629DC1D92379d243a0E6a";
const WSDA = "0xE4095a910209D7BE03B55D02F40d4554B1666182";
const FACTORY = "0xCFE41fb5dA87916D84E7F22889087b4Ff7163cDE";

const FEE_TIERS = [100, 500, 3000, 10000];
const TEST_SIZES = ["1", "3", "5", "10", "25", "50", "100"];
const POLL_INTERVAL_MS = Number(process.env.POLL_MS || 15000);
const MIN_PROFIT_WSDA = ethers.parseEther(process.env.MIN_PROFIT_WSDA || "0.002");

const KNOWN_TOKENS = [
  { symbol: "PINE", address: "0xD1e6528D10398502677DFcB3ccD2FD4a657eDF99" },
  { symbol: "FREET", address: "0x0914BF761Af71F4A39DcE0E9ce71B7ed96c457E3" },
  { symbol: "SMAF", address: "0x2cE9e7c168035D61cc3a3655949C147c063EeCc4" },
  { symbol: "SDS", address: "0x9bA4035871119991fC7B420873345f9be92aF146" },
  { symbol: "GLNS", address: "0xE1a8FfD7280D5A278A9E8c6daFf6d391b59081B4" },
  { symbol: "FBAY", address: "0x3Acd3c10d4C080ace3662153913833081684cBB8" },
  { symbol: "EWM", address: "0x3BDC0adbA5ac8F68b977266ef308243443886CEa" },
  { symbol: "VPA", address: "0x983428b824D8462De6240bA19e790Bbf19703f33" },
  { symbol: "ARMS", address: "0x9B61324f0beE10f4624FE6E75c60943b73125e81" },
  { symbol: "HEC", address: "0xBCdA8739687C12EEc3206d8AEC80c32a3C545Ae9" },
  { symbol: "ZSM", address: "0x828Df8009adD5279b9133c39955eE95bdCAAE476" },
  { symbol: "WPX", address: "0xfaeCbE5956a02e45Ee663922174F955ae78D0309" },
  { symbol: "SKMH", address: "0xe787BfFC078A0231a038Be1Fb199B9c6FD1d511a" },
  { symbol: "AIR", address: "0x4cE5ef02F9aEbb80BB4e327F76DFb95eac1B69A6" },
  { symbol: "SIT", address: "0xF102009Cd862Fc714e01c46591c3DF10D097f7B9" },
  { symbol: "LNH", address: "0xcb13385a82565E2090B9275e49C5CBbdB1875aEA" },
  { symbol: "IDM", address: "0x4Ae77f557c5aAcA450EeC79B929b5Cd06A8b8e6d" },
  { symbol: "MBF", address: "0xF74106911432657a24b0D85257d40F24f801cc01" },
  { symbol: "CSF", address: "0x49c27873E134A62231C8867f7f5d6b9ebfd7AA78" },
  { symbol: "DAN", address: "0xb0040F8B957329BFB2615dC081c1666540A153Bd" },
  { symbol: "SLND", address: "0x91210544fF2218c2670693682B53d6362b9915eF" },
  { symbol: "TRL", address: "0xe077af3aE012cAa3eD975Eb1006b62090FaA2942" },
  { symbol: "VPD", address: "0x345B20D4fca08376f19145C36c531A1821AF96c4" },
  { symbol: "VLCP", address: "0xE7C1F17Cc6aC5CEB7f763DcE84310D2c26bDF927" },
  { symbol: "TAP", address: "0x2b78034DBEA0cE70e662c9aA238db5CAF3CfE28F" },
  { symbol: "VPM", address: "0x4ACc2B052665b731182829178eB369797Ee44170" },
  { symbol: "VMB", address: "0xe2f49f86C02E627b2e86809424737b79b2651B8c" },
  { symbol: "AITT", address: "0xaAADd5D2BB88fBdaa426fFdb95b917B861fe94bB" },
  { symbol: "GSML", address: "0x09F0b54101e08607A9e5E4C956A9b47Ef5fb24DB" },
  { symbol: "AMHS", address: "0x75791A9C2703C300AF7716c19fbC2d3Aa1C87fA0" },
  { symbol: "ALNS", address: "0xdc0EF76F3D82D275AaE268781a166C5Ea078C1b7" },
  { symbol: "AILP", address: "0xA80C9a3B7a92F181648209Cb98E1974d05cbe68f" },
  { symbol: "SDFL", address: "0x63Ec72E6A6D6B4f8725c76BD279Bee162663b75B" },
  { symbol: "SFAR", address: "0x641a328505134b16A2B385670a0062E911871Df5" },
  { symbol: "EZY", address: "0x71bF57a174156ebBc9c935A8490c1C4C1DBe6F00" },
  { symbol: "FLT", address: "0x908dA7121a392CB929C3578bed9A1E5a6aD15939" },
  { symbol: "HAQ", address: "0x04E0A7503c64eF7a143B92B60B471BAEdC81CAb9" },
  { symbol: "DBN", address: "0x0d3eC7134AC8708A891773B35329555C24a3bAd6" },
  { symbol: "BZST", address: "0xf4A4f13821bA28Cba5Bc30a3965582a5339244ee" },
  { symbol: "XEN", address: "0x53167fF5810ff1886FC554E672994C232126383E" },
  { symbol: "NGEC", address: "0x88a53e067A6D2be71248d7b660Ae72CC47F82d88" },
];

const FACTORY_ABI = [
  "function getPool(address tokenA, address tokenB, uint24 fee) view returns (address)",
];
const POOL_ABI = [
  "function liquidity() view returns (uint128)",
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16, uint16, uint16, uint8, bool)",
];

const logPath = path.join(__dirname, "bot.log");
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  fs.appendFileSync(logPath, line + "\n");
}

function loadPrivateKey() {
  const raw = fs.readFileSync(path.join(__dirname, ".env"), "utf8").trim();
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(raw)) return raw.startsWith("0x") ? raw : "0x" + raw;
  const m = raw.match(/PRIVATE_KEY\s*=\s*["']?([^"'\r\n]+)/);
  if (m) return m[1].startsWith("0x") ? m[1] : "0x" + m[1];
  throw new Error("Cannot parse private key from .env");
}

function encodePath(tokenIn, fee, tokenOut) {
  return ethers.solidityPacked(["address", "uint24", "address"], [tokenIn, fee, tokenOut]);
}

async function discoverPools(provider) {
  const factory = new ethers.Contract(FACTORY, FACTORY_ABI, provider);
  const discovered = [];
  for (let i = 0; i < KNOWN_TOKENS.length; i += 8) {
    const batch = KNOWN_TOKENS.slice(i, i + 8);
    await Promise.all(
      batch.map(async (tok) => {
        const pools = [];
        await Promise.all(
          FEE_TIERS.map(async (fee) => {
            try {
              const addr = await factory.getPool(WSDA, tok.address, fee);
              if (addr !== ethers.ZeroAddress) {
                pools.push({
                  fee,
                  address: addr,
                  contract: new ethers.Contract(addr, POOL_ABI, provider),
                });
              }
            } catch {}
          })
        );
        if (pools.length >= 2) {
          discovered.push({ token: tok, pools });
        }
      })
    );
  }
  return discovered;
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const wallet = new ethers.Wallet(loadPrivateKey(), provider);
  const artifact = JSON.parse(
    fs.readFileSync(path.join(__dirname, "artifacts", "SidraFlashArbV3.json"), "utf8")
  );
  const arb = new ethers.Contract(CONTRACT_ADDRESS, artifact.abi, wallet);

  log(`Starting SidraFlashArbV3 Bot (${dryRun ? "DRY-RUN" : "LIVE BROADCAST"})`);
  log(`Contract: ${CONTRACT_ADDRESS} | Wallet: ${wallet.address}`);
  log(`Min profit threshold: ${ethers.formatEther(MIN_PROFIT_WSDA)} WSDA | Poll: ${POLL_INTERVAL_MS}ms`);

  const tokenPools = await discoverPools(provider);
  const poolCount = tokenPools.reduce((a, b) => a + b.pools.length, 0);
  log(`Cached ${poolCount} pools across ${tokenPools.length} multi-tier tokens.`);

  let cycle = 0;
  let totalProfit = 0n;
  let tradesExecuted = 0;

  while (true) {
    cycle++;
    const t0 = Date.now();
    try {
      // Refresh slot0 + liquidity for all cached pools in parallel batches
      const candidates = [];

      for (let i = 0; i < tokenPools.length; i += 10) {
        const batch = tokenPools.slice(i, i + 10);
        await Promise.all(
          batch.map(async ({ token, pools }) => {
            const live = [];
            await Promise.all(
              pools.map(async (p) => {
                try {
                  const [liq, slot0] = await Promise.all([
                    p.contract.liquidity(),
                    p.contract.slot0(),
                  ]);
                  if (liq > 0n && slot0.sqrtPriceX96 > 0n) {
                    live.push({
                      fee: p.fee,
                      address: p.address,
                      liquidity: liq,
                      tick: Number(slot0.tick),
                    });
                  }
                } catch {}
              })
            );
            if (live.length < 2) return;

            // Pre-filter: 1 tick ~= 1 bp (0.01%); fee is in 1e-6 so fee/100 = bps.
            // Only simulate pairs where |tickA - tickB| > (feeA + feeB) / 100 * 0.85
            for (const buyPool of live) {
              for (const sellPool of live) {
                if (buyPool.address === sellPool.address) continue;
                const tickDiff = Math.abs(buyPool.tick - sellPool.tick);
                const feeTicks = (buyPool.fee + sellPool.fee) / 100;
                if (tickDiff >= feeTicks * 0.85) {
                  candidates.push({ token, buyPool, sellPool, tickDiff, feeTicks });
                }
              }
            }
          })
        );
      }

      let bestOpp = null;
      for (const c of candidates) {
        const sellPath = encodePath(c.token.address, c.sellPool.fee, WSDA);
        for (const sizeStr of TEST_SIZES) {
          const amountIn = ethers.parseEther(sizeStr);
          try {
            const profit = await arb.executeFlashArb.staticCall(
              c.buyPool.address,
              amountIn,
              sellPath,
              MIN_PROFIT_WSDA,
              wallet.address
            );
            if (!bestOpp || profit > bestOpp.profit) {
              bestOpp = { ...c, sellPath, amountIn, sizeStr, profit };
            }
          } catch {}
        }
      }

      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);

      if (bestOpp) {
        log(
          `[Cycle #${cycle} ${elapsed}s] HIT! ${bestOpp.token.symbol} buy(${bestOpp.buyPool.fee})->sell(${bestOpp.sellPool.fee}) size=${bestOpp.sizeStr} WSDA | estProfit=${ethers.formatEther(bestOpp.profit)} WSDA`
        );

        if (!dryRun) {
          try {
            const minProfit = (bestOpp.profit * 85n) / 100n;
            const tx = await arb.executeFlashArb(
              bestOpp.buyPool.address,
              bestOpp.amountIn,
              bestOpp.sellPath,
              minProfit > MIN_PROFIT_WSDA ? minProfit : MIN_PROFIT_WSDA,
              wallet.address
            );
            log(`  Tx sent: ${tx.hash}`);
            const receipt = await tx.wait();
            tradesExecuted++;
            totalProfit += bestOpp.profit;
            log(
              `  CONFIRMED block=${receipt.blockNumber} gasUsed=${receipt.gasUsed} | totalTrades=${tradesExecuted} cumEstProfit=${ethers.formatEther(totalProfit)} WSDA`
            );
          } catch (txErr) {
            log(`  Tx failed/reverted: ${txErr.shortMessage || txErr.message}`);
          }
        }
      } else if (cycle === 1 || cycle % 4 === 0) {
        log(
          `[Cycle #${cycle} ${elapsed}s] Checked ${candidates.length} spread candidates — none above ${ethers.formatEther(MIN_PROFIT_WSDA)} WSDA threshold.`
        );
      }
    } catch (err) {
      log(`[Cycle #${cycle}] RPC/Loop error: ${err.shortMessage || err.message}`);
    }

    await sleep(POLL_INTERVAL_MS);
  }
}

main().catch((err) => {
  log(`FATAL: ${err.message || err}`);
  process.exit(1);
});
