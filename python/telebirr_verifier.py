#!/usr/bin/env python3
"""
Telebirr receipt verifier.

Input: the transaction/receipt code (or the full receipt link).
It opens https://transactioninfo.ethiotelecom.et/receipt/<code> and reads:
  - transaction ID
  - amount
  - date/time
  - status

Install:  pip install requests beautifulsoup4
Usage:    python telebirr_verifier.py DDQ18SQ4KF
          python telebirr_verifier.py DDQ18SQ4KF --amount 247.50
Import:   from telebirr_verifier import verify; verify("DDQ18SQ4KF")

NOTE: Telebirr often blocks/times out requests from non-Ethiopian IPs.
Run this on a server or PC inside Ethiopia.
"""
import argparse
import json
import re
import sys

import requests
from bs4 import BeautifulSoup

BASE = "https://transactioninfo.ethiotelecom.et/receipt/"

def _norm(label: str) -> str:
    """Labels look like 'Amharic/English'. Keep the English part, lowercased."""
    return label.split("/")[-1].strip().rstrip(":").lower()


def _to_number(s):
    if not s:
        return None
    m = re.search(r"-?\d[\d,]*\.?\d*", s)
    return float(m.group(0).replace(",", "")) if m else None


def extract_code(text: str) -> str:
    """Accept a bare code or a full receipt link."""
    text = text.strip()
    m = re.search(r"(?:receipt/(?:view\?transactionno=)?|reference=|transactionno=)([A-Za-z0-9]+)", text)
    return m.group(1) if m else text


def parse_receipt(html: str, code: str) -> dict:
    soup = BeautifulSoup(html, "html.parser")
    for t in soup(["script", "style"]):
        t.decompose()
    items = list(soup.stripped_strings)
    norm = [_norm(s) for s in items]

    def after(label):
        for i, n in enumerate(norm):
            if n == label and i + 1 < len(items):
                return items[i + 1]
        return None

    out = {}
    # Invoice table: 3 headers (Invoice No. | Payment date | Settled Amount)
    # followed by 3 values in the same order.
    for i, n in enumerate(norm):
        if n == "invoice no." and norm[i + 1:i + 3] == ["payment date", "settled amount"]:
            vals = items[i + 3:i + 6]
            if len(vals) == 3:
                out["transaction_id"], out["date_time"], out["settled_amount"] = vals
            break

    out["status"] = after("transaction status")
    out["payer"] = after("payer name")
    out["receiver"] = after("credited party name")
    out["total_amount"] = after("total paid amount")
    out["service_fee"] = after("service fee")
    out["reason"] = after("payment reason")

    # Fallbacks for other receipt types (e.g. package purchases)
    text = " ".join(items)
    if not out.get("date_time"):
        m = re.search(r"\d{2}-\d{2}-\d{4}\s+\d{2}:\d{2}:\d{2}", text)
        if m:
            out["date_time"] = m.group(0)
    if not out.get("transaction_id") and code.upper() in text.upper():
        out["transaction_id"] = code

    out["amount"] = _to_number(out.get("settled_amount")) or _to_number(out.get("total_amount"))
    return {k: v for k, v in out.items() if v is not None}


def verify(code_or_link: str, expected_amount: float | None = None, timeout: int = 20) -> dict:
    code = extract_code(code_or_link)
    result = {"code": code, "found": False, "verified": False}
    try:
        r = requests.get(BASE + code, timeout=timeout,
                         headers={"User-Agent": "Mozilla/5.0"})
    except requests.RequestException as e:
        result["error"] = f"Could not reach Telebirr ({e}). Run from an Ethiopian IP."
        return result
    if r.status_code != 200:
        result["error"] = f"Telebirr returned HTTP {r.status_code}"
        return result

    data = parse_receipt(r.text, code)
    tid = (data.get("transaction_id") or "").strip()
    result["details"] = data
    result["found"] = bool(tid and tid.upper() == code.upper()) or bool(data.get("amount"))

    checks = {"id_matches": tid.upper() == code.upper() if tid else False,
              "has_amount": data.get("amount") is not None,
              "has_time": bool(data.get("date_time"))}
    status = (data.get("status") or "").lower()
    if status:
        checks["status_completed"] = "complet" in status or "success" in status
    if expected_amount is not None and data.get("amount") is not None:
        checks["amount_matches"] = abs(data["amount"] - expected_amount) < 0.01
    result["checks"] = checks
    result["verified"] = all(checks.values())
    return result


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("code", help="verification/transaction code or receipt link")
    ap.add_argument("--amount", type=float, help="expected amount (optional)")
    args = ap.parse_args()
    print(json.dumps(verify(args.code, args.amount), indent=2, ensure_ascii=False))
    sys.exit(0)
