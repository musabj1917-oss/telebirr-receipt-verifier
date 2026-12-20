const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const CHECK_NAMES = {
  id_matches: "Transaction ID matches",
  has_amount: "Amount found",
  has_time: "Date and time found",
  status_completed: "Status is completed",
  amount_matches: "Amount is the expected one",
};

function row(label, value, cls) {
  if (!value && value !== 0) return "";
  return `<div class="row ${cls || ""}"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
}

function render(r) {
  if (r.error) return `<div class="err">${esc(r.error)}</div>`;
  const d = r.details || {};
  const checks = r.checks || {};
  const failed = Object.keys(checks).filter((k) => !checks[k]).map((k) => CHECK_NAMES[k] || k);
  const ok = r.verified;
  const why = ok ? "Every check passed." : "Failed: " + (failed.join(", ") || "receipt not found") + ".";

  const checkRows = Object.keys(checks)
    .map(
      (k) =>
        `<div class="check"><span>${esc(CHECK_NAMES[k] || k)}</span><b class="${checks[k] ? "ok" : "bad"}">${checks[k] ? "Yes" : "No"}</b></div>`
    )
    .join("");

  return `
    <section class="receipt">
      <p class="verdict ${ok ? "ok" : "bad"}">${ok ? "Verified" : "Not verified"}</p>
      <p class="why">${esc(why)}</p>
      <hr class="rule">
      <dl>
        ${row("Transaction ID", d.transaction_id)}
        ${row("Date and time", d.date_time)}
        ${row("Amount", d.settled_amount || d.total_amount, "big")}
        ${row("Total paid", d.total_amount)}
        ${row("Service fee", d.service_fee)}
        ${row("Status", d.status)}
        ${row("Payer", d.payer)}
        ${row("Receiver", d.receiver)}
        ${row("Reason", d.reason)}
      </dl>
      <hr class="rule">
      ${checkRows}
    </section>`;
}

async function check() {
  const code = $("code").value.trim();
  if (!code) {
    $("out").innerHTML = '<div class="err">Enter a transaction code first.</div>';
    return;
  }
  const amount = $("amount").value.trim();
  const btn = $("go");
  btn.disabled = true;
  btn.textContent = "Checking...";
  try {
    const q = new URLSearchParams({ code });
    if (amount) q.set("amount", amount);
    const res = await fetch("/api/verify?" + q.toString());
    $("out").innerHTML = render(await res.json());
  } catch (e) {
    $("out").innerHTML = '<div class="err">Could not reach the local server. Is it still running?</div>';
  } finally {
    btn.disabled = false;
    btn.textContent = "Check receipt";
  }
}

$("go").addEventListener("click", check);
["code", "amount"].forEach((id) =>
  $(id).addEventListener("keydown", (e) => {
    if (e.key === "Enter") check();
  })
);
