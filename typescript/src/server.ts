import { createServer, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verify } from "./verifier.js";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web");
const PORT = Number(process.env.PORT ?? 5000);
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (url.pathname === "/api/verify") {
    const code = (url.searchParams.get("code") ?? "").trim();
    if (!code) return json(res, 400, { error: "Missing transaction code." });
    const raw = (url.searchParams.get("amount") ?? "").replace(/,/g, "").trim();
    const expected = raw ? Number(raw) : undefined;
    if (expected !== undefined && Number.isNaN(expected)) {
      return json(res, 400, { error: "Amount must be a number." });
    }
    return json(res, 200, await verify(code, expected));
  }

  const rel = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const file = path.resolve(WEB, rel);
  if (!file.startsWith(WEB + path.sep)) {
    res.writeHead(403);
    return res.end();
  }
  try {
    const data = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}).listen(PORT, "127.0.0.1", () => console.log(`http://localhost:${PORT}`));
