import { verify } from "./verifier.js";

// Usage: npm run cli -- <code> [--amount 200]
const args = process.argv.slice(2);
const code = args[0];
const i = args.indexOf("--amount");
const amount = i >= 0 ? Number(args[i + 1]) : undefined;

if (!code || (amount !== undefined && Number.isNaN(amount))) {
  console.error("Usage: npm run cli -- <code> [--amount 200]");
  process.exit(1);
}

console.log(JSON.stringify(await verify(code, amount), null, 2));
