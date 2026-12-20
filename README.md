# Telebirr receipt verifier

Enter a Telebirr transaction code. The verifier opens the receipt page on Ethio Telecom's site and checks the transaction ID, amount, date and time, and status.

The same logic is written in three languages, and one web UI works with any of them.

```
python/       Flask backend + CLI (tested)
typescript/   Node 18+ backend + CLI, no runtime dependencies
rust/         CLI (reqwest + scraper)
web/          index.html, style.css, app.js (talks to /api/verify)
```

## Run

**Python**

```
cd python
pip install -r requirements.txt
python telebirr_verifier.py DLD3I9CLOJ --amount 200   # CLI
python app.py                                          # web UI at http://localhost:5000
```

**TypeScript**

```
cd typescript
npm install
npm run cli -- DLD3I9CLOJ --amount 200
npm run dev                                            # web UI at http://localhost:5000
```

**Rust**

```
cd rust
cargo run --release -- DLD3I9CLOJ --amount 200
```

## API contract

`GET /api/verify?code=<code>&amount=<optional birr>` returns:

```json
{
  "code": "DLD3I9CLOJ",
  "found": true,
  "verified": true,
  "details": { "transaction_id": "...", "date_time": "...", "amount": 200, "status": "Completed" },
  "checks": { "id_matches": true, "has_amount": true, "has_time": true, "status_completed": true }
}
```

`verified` is true only when every check passes. With `amount`, an `amount_matches` check is added and compared to the settled amount.

## Notes

- Telebirr often blocks requests from outside Ethiopia. Run the backend from an Ethiopian connection.
- The parser matches the English half of the Amharic/English labels on the receipt. If Telebirr changes its layout, update the labels in all three parsers.
- A valid receipt can be reused for a different order. Also check the receiver, and store used transaction IDs.
- The Python version is tested against a real receipt. The TypeScript and Rust ports follow the same logic but have not been run yet.
