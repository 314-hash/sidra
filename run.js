require("./loadEnv");
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const RPC_URL = process.env.SIDRA_RPC_URL || "https://node.sidrachain.com";
const EXPECTED_CHAIN_ID = 97453n;

// Deployed SidraFlashArbV3 on Sidra Chain
const CONTRACT_ADDRESS =
  process.env.ARB_CONTRACT || "0x987Ec4E532A8f3A8FB6629DC1D92379d243a0E6a";
const WSDA = "0xE4095a910209D7BE03B55D02F40d4554B1666182";

const POOL_ABI = [
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function fee() view returns (uint24)",
];

function loadPrivateKey() {
  const envPath = path.join(__dirname, ".env");
  const raw = fs.readFileSync(envPath, "utf8").trim();
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(raw)) {
    return raw.startsWith("0x") ? raw : "0x" + raw;
  }
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^\s*PRIVATE_KEY\s*=\s*(.+)\s*$/);
    if (match) {
      const val = match[1].trim().replace(/^["']|["']$/g, "");
      return val.startsWith("0x") ? val : "0x" + val;
    }
  }
  throw new Error("Could not parse private key from .env");
}

/**
 * Encodes a Uniswap V3 swap path: [tokenA, fee1, tokenB, fee2, tokenC, ...]
 * Example: encodePath([tokenBorrowed, WSDA], [3000])
 */
function encodePath(tokens, fees) {
  if (tokens.length !== fees.length + 1) {
    throw new Error("tokens.length must equal fees.length + 1");
  }
  const types = [];
  const values = [];
  for (let i = 0; i < fees.length; i++) {
    types.push("address", "uint24");
    values.push(tokens[i], fees[i]);
  }
  types.push("address");
  values.push(tokens[tokens.length - 1]);
  return ethers.solidityPacked(types, values);
}

/**
 * Parses a route spec string like:
 *   "3000"                              -> tokenBorrowed --(3000)--> WSDA
 *   "500,0xMidToken,3000"               -> tokenBorrowed --(500)--> 0xMidToken --(3000)--> WSDA
 */
function parseRouteSpec(spec, tokenBorrowed) {
  const parts = spec.split(",").map((s) => s.trim());
  const tokens = [tokenBorrowed];
  const fees = [];
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) {
      fees.push(Number(parts[i]));
    } else {
      if (!ethers.isAddress(parts[i])) {
        throw new Error(`Invalid hop token address in route: ${parts[i]}`);
      }
      tokens.push(parts[i]);
    }
  }
  tokens.push(WSDA);
  return encodePath(tokens, fees);
}

async function main() {
  const args = process.argv.slice(2);
  const broadcast = args.includes("--broadcast");
  const positional = args.filter((a) => !a.startsWith("--"));

  const cmd = positional[0];
  if (!cmd || cmd === "help") {
    console.log(`Usage:
  1) Single-path flash arb (simulate by default, add --broadcast to send):
     node run.js arb <poolBuy> <wsdaAmount> <sellRoute> [minProfitWsda] [profitRecipient] [--broadcast]
       Example: node run.js arb 0xPoolBuy 10 3000 0.01
       Multi-hop route: "500,0xMidToken,3000" (tokenBorrowed -> 0.05% -> Mid -> 0.3% -> WSDA)

  2) Split-route flash arb (1-4 exit paths, bps must sum to 10000):
     node run.js split <poolBuy> <wsdaAmount> <route1;route2> <bps1,bps2> [minProfitWsda] [profitRecipient] [--broadcast]
       Example: node run.js split 0xPoolBuy 50 "500;3000" 6000,4000 0.05

  3) Authorize or revoke a caller wallet (owner only):
     node run.js set-caller <address> <true|false> --broadcast
`);
    return;
  }

  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const network = await provider.getNetwork();
  if (network.chainId !== EXPECTED_CHAIN_ID) {
    throw new Error(`Wrong chainId ${network.chainId}, expected ${EXPECTED_CHAIN_ID}`);
  }

  const wallet = new ethers.Wallet(loadPrivateKey(), provider);
  const artifact = JSON.parse(
    fs.readFileSync(path.join(__dirname, "artifacts", "SidraFlashArbV3.json"), "utf8")
  );
  const arb = new ethers.Contract(CONTRACT_ADDRESS, artifact.abi, wallet);

  if (cmd === "set-caller") {
    const caller = positional[1];
    const allowed = positional[2] === "true";
    if (!ethers.isAddress(caller)) throw new Error("Invalid caller address");
    if (!broadcast) {
      console.log(`Dry run: setCaller(${caller}, ${allowed}). Add --broadcast to send.`);
      return;
    }
    const tx = await arb.setCaller(caller, allowed);
    console.log(`Tx sent: ${tx.hash}`);
    await tx.wait();
    console.log(`Updated isCaller(${caller}) = ${allowed}`);
    return;
  }

  if (cmd === "arb" || cmd === "split") {
    const poolBuy = positional[1];
    const wsdaAmountStr = positional[2];
    if (!ethers.isAddress(poolBuy)) throw new Error("Invalid poolBuy address");

    const pool = new ethers.Contract(poolBuy, POOL_ABI, provider);
    const [t0, t1, buyFee] = await Promise.all([pool.token0(), pool.token1(), pool.fee()]);
    let tokenBorrowed;
    if (t0.toLowerCase() === WSDA.toLowerCase()) {
      tokenBorrowed = t1;
    } else if (t1.toLowerCase() === WSDA.toLowerCase()) {
      tokenBorrowed = t0;
    } else {
      throw new Error(`Pool ${poolBuy} does not contain WSDA`);
    }

    const wsdaAmountIn = ethers.parseEther(wsdaAmountStr);
    let minProfit, recipient;

    console.log(`Contract:       ${CONTRACT_ADDRESS}`);
    console.log(`Caller:         ${wallet.address}`);
    console.log(`poolBuy:        ${poolBuy} (fee=${buyFee})`);
    console.log(`tokenBorrowed:  ${tokenBorrowed}`);
    console.log(`wsdaAmountIn:   ${wsdaAmountStr} WSDA`);

    if (cmd === "arb") {
      const routeSpec = positional[3];
      minProfit = ethers.parseEther(positional[4] || "0");
      recipient = positional[5] || wallet.address;
      const sellPath = parseRouteSpec(routeSpec, tokenBorrowed);

      console.log(`sellPath:       ${sellPath}`);
      console.log(`minProfit:      ${ethers.formatEther(minProfit)} WSDA`);
      console.log(`recipient:      ${recipient}`);

      // Always simulate first with staticCall
      const simProfit = await arb.executeFlashArb.staticCall(
        poolBuy,
        wsdaAmountIn,
        sellPath,
        minProfit,
        recipient
      );
      console.log(`Simulation SUCCESS! Expected netProfit: ${ethers.formatEther(simProfit)} WSDA`);

      if (!broadcast) {
        console.log("Dry run complete. Add --broadcast to execute on-chain.");
        return;
      }

      const tx = await arb.executeFlashArb(
        poolBuy,
        wsdaAmountIn,
        sellPath,
        minProfit,
        recipient
      );
      console.log(`Tx sent: ${tx.hash}`);
      const receipt = await tx.wait();
      console.log(`Confirmed in block ${receipt.blockNumber}, gasUsed=${receipt.gasUsed}`);
      console.log(`Explorer: https://ledger.sidrachain.com/tx/${tx.hash}`);
    } else {
      const routeSpecs = positional[3].split(";").map((s) => s.trim()).filter(Boolean);
      const splitBps = positional[4].split(",").map((n) => Number(n.trim()));
      minProfit = ethers.parseEther(positional[5] || "0");
      recipient = positional[6] || wallet.address;

      const sellPaths = routeSpecs.map((r) => parseRouteSpec(r, tokenBorrowed));

      console.log(`legs:           ${sellPaths.length}`);
      console.log(`splitBps:       [${splitBps.join(", ")}]`);
      console.log(`minProfit:      ${ethers.formatEther(minProfit)} WSDA`);
      console.log(`recipient:      ${recipient}`);

      const simProfit = await arb.executeSplitFlashArb.staticCall(
        poolBuy,
        wsdaAmountIn,
        sellPaths,
        splitBps,
        minProfit,
        recipient
      );
      console.log(`Simulation SUCCESS! Expected netProfit: ${ethers.formatEther(simProfit)} WSDA`);

      if (!broadcast) {
        console.log("Dry run complete. Add --broadcast to execute on-chain.");
        return;
      }

      const tx = await arb.executeSplitFlashArb(
        poolBuy,
        wsdaAmountIn,
        sellPaths,
        splitBps,
        minProfit,
        recipient
      );
      console.log(`Tx sent: ${tx.hash}`);
      const receipt = await tx.wait();
      console.log(`Confirmed in block ${receipt.blockNumber}, gasUsed=${receipt.gasUsed}`);
      console.log(`Explorer: https://ledger.sidrachain.com/tx/${tx.hash}`);
    }
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => {
  console.error("Error:", err.shortMessage || err.reason || err.message || err);
  process.exit(1);
});
