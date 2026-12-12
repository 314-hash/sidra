require("./loadEnv");
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const RPC_URL = process.env.SIDRA_RPC_URL || "https://node.sidrachain.com";
const EXPECTED_CHAIN_ID = 97453n;

function loadPrivateKey() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) {
    throw new Error(".env file not found");
  }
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

async function main() {
  const args = process.argv.slice(2);
  const broadcast = args.includes("--broadcast");
  const checkOnly = args.includes("--check");
  const positional = args.filter((a) => !a.startsWith("--"));

  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const network = await provider.getNetwork();
  if (network.chainId !== EXPECTED_CHAIN_ID) {
    throw new Error(
      `Unexpected chainId: got ${network.chainId}, expected ${EXPECTED_CHAIN_ID} (Sidra Chain)`
    );
  }

  const pk = loadPrivateKey();
  const wallet = new ethers.Wallet(pk, provider);
  const balance = await provider.getBalance(wallet.address);
  const feeData = await provider.getFeeData();

  console.log(`Network: Sidra Chain (chainId=${network.chainId})`);
  console.log(`RPC: ${RPC_URL}`);
  console.log(`Deployer: ${wallet.address}`);
  console.log(`Balance: ${ethers.formatEther(balance)} SDA`);
  if (feeData.gasPrice) {
    console.log(`Gas Price: ${ethers.formatUnits(feeData.gasPrice, "gwei")} gwei`);
  }

  if (checkOnly) {
    return;
  }

  const wsda = positional[0] || process.env.WSDA_ADDRESS;
  const router = positional[1] || process.env.ROUTER_ADDRESS;
  const callersRaw = positional[2] || process.env.INITIAL_CALLERS || "";
  const initialCallers = callersRaw
    ? callersRaw.split(",").map((a) => a.trim()).filter(Boolean)
    : [];

  if (!wsda || !ethers.isAddress(wsda)) {
    throw new Error("Missing or invalid WSDA address (arg 1 or WSDA_ADDRESS)");
  }
  if (!router || !ethers.isAddress(router)) {
    throw new Error("Missing or invalid ROUTER address (arg 2 or ROUTER_ADDRESS)");
  }
  for (const c of initialCallers) {
    if (!ethers.isAddress(c)) {
      throw new Error(`Invalid initial caller address: ${c}`);
    }
  }

  // Verify WSDA and ROUTER have deployed code on Sidra Chain
  const [wsdaCode, routerCode] = await Promise.all([
    provider.getCode(wsda),
    provider.getCode(router),
  ]);
  if (wsdaCode === "0x") {
    throw new Error(`WSDA address ${wsda} has no contract code on Sidra Chain`);
  }
  if (routerCode === "0x") {
    throw new Error(`ROUTER address ${router} has no contract code on Sidra Chain`);
  }

  const artifactPath = path.join(__dirname, "artifacts", "SidraFlashArbV3.json");
  if (!fs.existsSync(artifactPath)) {
    throw new Error("Artifact not found. Run `node compile.js` first.");
  }
  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));

  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
  const deployTx = await factory.getDeployTransaction(wsda, router, initialCallers);
  const gasEstimate = await provider.estimateGas({ ...deployTx, from: wallet.address });
  const estCost = feeData.gasPrice ? gasEstimate * feeData.gasPrice : 0n;

  console.log(`Constructor args:`);
  console.log(`  _wsda: ${wsda}`);
  console.log(`  _router: ${router}`);
  console.log(`  _initialCallers: [${initialCallers.join(", ")}]`);
  console.log(`Estimated Gas: ${gasEstimate.toString()}`);
  if (estCost > 0n) {
    console.log(`Estimated Cost: ${ethers.formatEther(estCost)} SDA`);
  }

  if (!broadcast) {
    console.log("Dry run complete. Pass --broadcast to deploy.");
    return;
  }

  console.log("Deploying SidraFlashArbV3 to Sidra Chain...");
  const contract = await factory.deploy(wsda, router, initialCallers);
  const tx = contract.deploymentTransaction();
  console.log(`Tx hash: ${tx.hash}`);
  await contract.waitForDeployment();
  const deployedAddress = await contract.getAddress();
  console.log(`Deployed SidraFlashArbV3 at: ${deployedAddress}`);
  console.log(`Explorer: https://ledger.sidrachain.com/address/${deployedAddress}`);
}

main().catch((err) => {
  console.error("Error:", err.message || err);
  process.exit(1);
});
