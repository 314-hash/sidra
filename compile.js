const fs = require("fs");
const path = require("path");
const solc = require("solc");

const contractPath = path.join(__dirname, "flashloan.sol");
const source = fs.readFileSync(contractPath, "utf8");

const input = {
  language: "Solidity",
  sources: {
    "flashloan.sol": {
      content: source,
    },
  },
  settings: {
    evmVersion: "paris",
    viaIR: true,
    optimizer: {
      enabled: true,
      runs: 200,
    },
    outputSelection: {
      "*": {
        "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "metadata"],
      },
    },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input)));

let hasErrors = false;
if (output.errors && output.errors.length > 0) {
  for (const err of output.errors) {
    console.error(`[${err.severity.toUpperCase()}] ${err.formattedMessage}`);
    if (err.severity === "error") hasErrors = true;
  }
}

if (hasErrors) {
  process.exit(1);
}

const compiled = output.contracts["flashloan.sol"]["SidraFlashArbV3"];
if (!compiled) {
  console.error("Contract SidraFlashArbV3 not found in compilation output.");
  process.exit(1);
}

const outDir = path.join(__dirname, "artifacts");
fs.mkdirSync(outDir, { recursive: true });

const artifact = {
  contractName: "SidraFlashArbV3",
  compilerVersion: solc.version(),
  evmVersion: "paris",
  optimizer: { enabled: true, runs: 200 },
  abi: compiled.abi,
  bytecode: "0x" + compiled.evm.bytecode.object,
  deployedBytecode: "0x" + compiled.evm.deployedBytecode.object,
};

const outPath = path.join(outDir, "SidraFlashArbV3.json");
fs.writeFileSync(outPath, JSON.stringify(artifact, null, 2));

const runtimeBytes = compiled.evm.deployedBytecode.object.length / 2;
console.log(`Compiled SidraFlashArbV3 successfully.`);
console.log(`Compiler: ${solc.version()} (evmVersion: paris)`);
console.log(`Runtime bytecode size: ${runtimeBytes} bytes (EIP-170 limit: 24576 bytes)`);
console.log(`Artifact written to: ${outPath}`);
