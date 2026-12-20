const BASE = "https://transactioninfo.ethiotelecom.et/receipt/";

export interface Details {
  transaction_id?: string;
  date_time?: string;
  settled_amount?: string;
  status?: string;
  payer?: string;
  receiver?: string;
  total_amount?: string;
  service_fee?: string;
  reason?: string;
  amount?: number;
}

export interface VerifyResult {
  code: string;
  found: boolean;
  verified: boolean;
  error?: string;
  details?: Details;
  checks?: Record<string, boolean>;
}

/** Labels look like "Amharic/English". Keep the English part, lowercased. */
const norm = (label: string): string =>
  (label.split("/").pop() ?? "").trim().replace(/:$/, "").toLowerCase();

function toNumber(s?: string): number | undefined {
  if (!s) return undefined;
  const m = s.match(/-?\d[\d,]*\.?\d*/);
  return m ? Number(m[0].replace(/,/g, "")) : undefined;
}

/** Accept a bare code or a full receipt link. */
export function extractCode(input: string): string {
  const t = input.trim();
  const m = t.match(/(?:receipt\/(?:view\?transactionno=)?|reference=|transactionno=)([A-Za-z0-9]+)/);
  return m ? m[1] : t;
}

/** Visible text pieces of the page, one per text node, like BeautifulSoup's stripped_strings. */
function toItems(html: string): string[] {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export function parseReceipt(html: string, code: string): Details {
  const items = toItems(html);
  const norms = items.map(norm);
  const after = (label: string): string | undefined => {
    const i = norms.indexOf(label);
    return i >= 0 ? items[i + 1] : undefined;
  };

  const out: Details = {};

  // Invoice table: 3 headers (Invoice No. | Payment date | Settled Amount), then 3 values.
  for (let i = 0; i < norms.length; i++) {
    if (
      norms[i] === "invoice no." &&
      norms[i + 1] === "payment date" &&
      norms[i + 2] === "settled amount" &&
      items.length >= i + 6
    ) {
      out.transaction_id = items[i + 3];
      out.date_time = items[i + 4];
      out.settled_amount = items[i + 5];
      break;
    }
  }

  out.status = after("transaction status");
  out.payer = after("payer name");
  out.receiver = after("credited party name");
  out.total_amount = after("total paid amount");
  out.service_fee = after("service fee");
  out.reason = after("payment reason");

  // Fallbacks for other receipt types (e.g. package purchases)
  const text = items.join(" ");
  if (!out.date_time) {
    const m = text.match(/\d{2}-\d{2}-\d{4}\s+\d{2}:\d{2}:\d{2}/);
    if (m) out.date_time = m[0];
  }
  if (!out.transaction_id && text.toUpperCase().includes(code.toUpperCase())) {
    out.transaction_id = code;
  }

  const amount = toNumber(out.settled_amount) || toNumber(out.total_amount);
  if (amount) out.amount = amount;
  return out;
}

export async function verify(input: string, expected?: number): Promise<VerifyResult> {
  const code = extractCode(input);
  const result: VerifyResult = { code, found: false, verified: false };

  let res: Response;
  try {
    res = await fetch(BASE + code, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    result.error = `Could not reach Telebirr (${(e as Error).message}). Run from an Ethiopian IP.`;
    return result;
  }
  if (res.status !== 200) {
    result.error = `Telebirr returned HTTP ${res.status}`;
    return result;
  }

  const d = parseReceipt(await res.text(), code);
  const tid = (d.transaction_id ?? "").trim();
  const idOk = tid !== "" && tid.toUpperCase() === code.toUpperCase();

  const checks: Record<string, boolean> = {
    id_matches: idOk,
    has_amount: d.amount !== undefined,
    has_time: Boolean(d.date_time),
  };
  if (d.status) {
    const s = d.status.toLowerCase();
    checks.status_completed = s.includes("complet") || s.includes("success");
  }
  if (expected !== undefined && d.amount !== undefined) {
    checks.amount_matches = Math.abs(d.amount - expected) < 0.01;
  }

  result.details = d;
  result.found = idOk || d.amount !== undefined;
  result.checks = checks;
  result.verified = Object.values(checks).every(Boolean);
  return result;
}
