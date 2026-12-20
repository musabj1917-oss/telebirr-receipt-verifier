#!/usr/bin/env python3
"""Web UI + JSON API. Serves ../web and GET /api/verify."""
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory

from telebirr_verifier import verify

WEB = Path(__file__).resolve().parent.parent / "web"
app = Flask(__name__, static_folder=str(WEB), static_url_path="")


@app.get("/")
def index():
    return send_from_directory(WEB, "index.html")


@app.get("/api/verify")
def api_verify():
    code = request.args.get("code", "").strip()
    if not code:
        return jsonify({"error": "Missing transaction code."}), 400
    amount = request.args.get("amount", "").strip()
    try:
        expected = float(amount.replace(",", "")) if amount else None
    except ValueError:
        return jsonify({"error": "Amount must be a number."}), 400
    return jsonify(verify(code, expected))


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
