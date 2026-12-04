---
title: Apertus API
emoji: 🏔️
colorFrom: red
colorTo: gray
sdk: gradio
sdk_version: 5.44.1
app_file: app.py
pinned: false
license: apache-2.0
models:
- swiss-ai/Apertus-8B-Instruct-2509
short_description: Minimal chat API for Apertus 8B Instruct on ZeroGPU
---

Minimal chat API for [swiss-ai/Apertus-8B-Instruct-2509](https://huggingface.co/swiss-ai/Apertus-8B-Instruct-2509),
the Swiss open LLM, on ZeroGPU. Used by the TCS scam-check prototype (Swiss {ai} Weeks, Lausanne) for its
wording check.

API endpoint `/chat`: inputs `messages_json` (JSON list of `{role, content}`), `max_tokens`, `temperature`;
returns a JSON string `{"content", "usage", "seconds"}`. Call it with an `Authorization: Bearer <HF token>`
header so the call runs on that account's ZeroGPU quota.
