const fs = require("fs");
const path = require("path");

function loadEnv(envPath = path.join(__dirname, ".env")) {
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  const trimmed = raw.trim();

  // Backward compatibility: raw 64-hex-char private key without KEY=VALUE
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(trimmed)) {
    if (!process.env.PRIVATE_KEY) {
      process.env.PRIVATE_KEY = trimmed.startsWith("0x") ? trimmed : "0x" + trimmed;
    }
    return;
  }

  for (const line of raw.split(/\r?\n/)) {
    const clean = line.trim();
    if (!clean || clean.startsWith("#")) continue;
    const eq = clean.indexOf("=");
    if (eq === -1) continue;
    const key = clean.slice(0, eq).trim();
    const val = clean.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnv();
module.exports = { loadEnv };
