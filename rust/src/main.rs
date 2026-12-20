//! Telebirr receipt verifier (CLI).
//! Usage: cargo run --release -- <code> [--amount 200]

use std::{env, process, time::Duration};

use regex::Regex;
use scraper::Html;
use serde_json::{json, Map, Value};

const BASE: &str = "https://transactioninfo.ethiotelecom.et/receipt/";

/// Labels look like "Amharic/English". Keep the English part, lowercased.
fn norm(label: &str) -> String {
    label
        .rsplit('/')
        .next()
        .unwrap_or("")
        .trim()
        .trim_end_matches(':')
        .to_lowercase()
}

fn to_number(s: &str) -> Option<f64> {
    let re = Regex::new(r"-?\d[\d,]*\.?\d*").unwrap();
    re.find(s)?.as_str().replace(',', "").parse().ok()
}

/// Accept a bare code or a full receipt link.
fn extract_code(input: &str) -> String {
    let re = Regex::new(r"(?:receipt/(?:view\?transactionno=)?|reference=|transactionno=)([A-Za-z0-9]+)").unwrap();
    match re.captures(input.trim()) {
        Some(c) => c[1].to_string(),
        None => input.trim().to_string(),
    }
}

/// Visible text pieces of the page, one per text node.
fn text_items(html: &str) -> Vec<String> {
    let strip = Regex::new(r"(?is)<(script|style).*?</(script|style)>").unwrap();
    let clean = strip.replace_all(html, " ");
    Html::parse_document(&clean)
        .root_element()
        .text()
        .map(|t| t.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|t| !t.is_empty())
        .collect()
}

fn parse_receipt(html: &str, code: &str) -> Map<String, Value> {
    let items = text_items(html);
    let norms: Vec<String> = items.iter().map(|s| norm(s)).collect();
    let after = |label: &str| -> Option<String> {
        norms
            .iter()
            .position(|n| n == label)
            .and_then(|i| items.get(i + 1))
            .cloned()
    };

    let mut out = Map::new();

    // Invoice table: 3 headers (Invoice No. | Payment date | Settled Amount), then 3 values.
    for i in 0..norms.len() {
        if norms[i] == "invoice no."
            && norms.get(i + 1).map(String::as_str) == Some("payment date")
            && norms.get(i + 2).map(String::as_str) == Some("settled amount")
            && items.len() >= i + 6
        {
            out.insert("transaction_id".into(), json!(items[i + 3]));
            out.insert("date_time".into(), json!(items[i + 4]));
            out.insert("settled_amount".into(), json!(items[i + 5]));
            break;
        }
    }

    for (key, label) in [
        ("status", "transaction status"),
        ("payer", "payer name"),
        ("receiver", "credited party name"),
        ("total_amount", "total paid amount"),
        ("service_fee", "service fee"),
        ("reason", "payment reason"),
    ] {
        if let Some(v) = after(label) {
            out.insert(key.into(), json!(v));
        }
    }

    // Fallbacks for other receipt types (e.g. package purchases)
    let text = items.join(" ");
    if !out.contains_key("date_time") {
        let re = Regex::new(r"\d{2}-\d{2}-\d{4}\s+\d{2}:\d{2}:\d{2}").unwrap();
        if let Some(m) = re.find(&text) {
            out.insert("date_time".into(), json!(m.as_str()));
        }
    }
    if !out.contains_key("transaction_id") && text.to_uppercase().contains(&code.to_uppercase()) {
        out.insert("transaction_id".into(), json!(code));
    }

    let amount = out
        .get("settled_amount")
        .and_then(Value::as_str)
        .and_then(to_number)
        .filter(|a| *a != 0.0)
        .or_else(|| out.get("total_amount").and_then(Value::as_str).and_then(to_number));
    if let Some(a) = amount {
        out.insert("amount".into(), json!(a));
    }
    out
}

fn verify(input: &str, expected: Option<f64>) -> Value {
    let code = extract_code(input);
    let fail = |msg: String| json!({ "code": code, "found": false, "verified": false, "error": msg });

    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Mozilla/5.0")
        .build()
        .unwrap();
    let resp = match client.get(format!("{BASE}{code}")).send() {
        Ok(r) => r,
        Err(e) => return fail(format!("Could not reach Telebirr ({e}). Run from an Ethiopian IP.")),
    };
    if resp.status().as_u16() != 200 {
        return fail(format!("Telebirr returned HTTP {}", resp.status().as_u16()));
    }

    let html = resp.text().unwrap_or_default();
    let d = parse_receipt(&html, &code);
    let tid = d.get("transaction_id").and_then(Value::as_str).unwrap_or("").trim().to_string();
    let id_ok = !tid.is_empty() && tid.eq_ignore_ascii_case(&code);
    let amount = d.get("amount").and_then(Value::as_f64);

    let mut checks = Map::new();
    checks.insert("id_matches".into(), json!(id_ok));
    checks.insert("has_amount".into(), json!(amount.is_some()));
    checks.insert("has_time".into(), json!(d.contains_key("date_time")));
    if let Some(s) = d.get("status").and_then(Value::as_str) {
        let s = s.to_lowercase();
        checks.insert("status_completed".into(), json!(s.contains("complet") || s.contains("success")));
    }
    if let (Some(exp), Some(a)) = (expected, amount) {
        checks.insert("amount_matches".into(), json!((a - exp).abs() < 0.01));
    }
    let verified = checks.values().all(|v| v == &json!(true));

    json!({
        "code": code,
        "found": id_ok || amount.is_some(),
        "verified": verified,
        "details": d,
        "checks": checks,
    })
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let Some(code) = args.first() else {
        eprintln!("Usage: cargo run --release -- <code> [--amount 200]");
        process::exit(1);
    };
    let expected = args
        .iter()
        .position(|a| a == "--amount")
        .and_then(|i| args.get(i + 1))
        .and_then(|v| v.replace(',', "").parse::<f64>().ok());

    println!("{}", serde_json::to_string_pretty(&verify(code, expected)).unwrap());
}
