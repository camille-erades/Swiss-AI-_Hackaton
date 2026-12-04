"""Apertus API: a minimal chat endpoint for the Swiss open LLM Apertus on ZeroGPU.

API (Gradio): endpoint `/chat`, inputs
  messages_json  JSON list of {"role": "system"|"user"|"assistant", "content": str}
  max_tokens     int (1..2500)
  temperature    float (0 = greedy)
returns a JSON string {"content": str, "usage": {"prompt_tokens": n, "completion_tokens": n}, "seconds": s}.

HTTP: POST /gradio_api/call/chat {"data": [messages_json, max_tokens, temperature]} -> {"event_id"},
then GET /gradio_api/call/chat/<event_id> (server-sent events; "event: complete" carries the result).
Send "Authorization: Bearer <HF token>" so the call runs on that account's ZeroGPU quota.
"""
import json
import os
import time

import gradio as gr
import spaces
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL_ID = os.getenv("MODEL_ID", "swiss-ai/Apertus-8B-Instruct-2509")
MAX_NEW_TOKENS = 2500
MAX_MESSAGES = 20
MAX_CHARS = 24000

tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
model = AutoModelForCausalLM.from_pretrained(MODEL_ID, torch_dtype=torch.bfloat16)
model.to("cuda")
model.eval()


def _parse_messages(raw):
    try:
        msgs = json.loads(raw) if isinstance(raw, str) else raw
    except json.JSONDecodeError as e:
        raise gr.Error(f"messages_json is not valid JSON: {e}")
    if not isinstance(msgs, list) or not msgs:
        raise gr.Error("messages_json must be a non-empty JSON list")
    out = []
    for m in msgs[:MAX_MESSAGES]:
        role = m.get("role") if isinstance(m, dict) else None
        content = m.get("content") if isinstance(m, dict) else None
        if role not in ("system", "user", "assistant") or not isinstance(content, str):
            raise gr.Error("each message needs role system|user|assistant and string content")
        out.append({"role": role, "content": content[:MAX_CHARS]})
    return out


def _duration(msgs, max_tokens, temperature):
    # Seconds of GPU to reserve: about 25 new tokens per second on a ZeroGPU slice, plus headroom.
    return int(min(120, 12 + max_tokens / 25))


@spaces.GPU(duration=_duration)
def _generate(msgs, max_tokens, temperature):
    text = tokenizer.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
    inputs = tokenizer([text], return_tensors="pt", add_special_tokens=False).to("cuda")
    kw = {"max_new_tokens": max_tokens, "pad_token_id": tokenizer.pad_token_id or tokenizer.eos_token_id}
    if temperature > 0:
        kw.update(do_sample=True, temperature=temperature, top_p=0.9)
    else:
        kw.update(do_sample=False)
    with torch.inference_mode():
        out = model.generate(**inputs, **kw)
    new = out[0][inputs.input_ids.shape[1]:]
    return tokenizer.decode(new, skip_special_tokens=True).strip(), int(inputs.input_ids.shape[1]), int(new.shape[0])


def chat(messages_json, max_tokens=400, temperature=0.0):
    msgs = _parse_messages(messages_json)
    mt = max(1, min(MAX_NEW_TOKENS, int(max_tokens or 400)))
    t = max(0.0, min(1.5, float(temperature or 0)))
    t0 = time.time()
    content, p_in, p_out = _generate(msgs, mt, t)
    return json.dumps(
        {"content": content, "usage": {"prompt_tokens": p_in, "completion_tokens": p_out}, "seconds": round(time.time() - t0, 2)},
        ensure_ascii=False,
    )


EXAMPLE = json.dumps(
    [
        {"role": "system", "content": "Answer in one short sentence."},
        {"role": "user", "content": "Was ist der Touring Club Schweiz?"},
    ],
    ensure_ascii=False,
)

demo = gr.Interface(
    fn=chat,
    inputs=[
        gr.Textbox(label="messages_json", lines=6, value=EXAMPLE),
        gr.Number(label="max_tokens", value=200, precision=0),
        gr.Slider(label="temperature", minimum=0, maximum=1.5, value=0, step=0.05),
    ],
    outputs=gr.Textbox(label="result (JSON)"),
    title="Apertus API",
    description=f"Minimal chat API for {MODEL_ID} (the Swiss open LLM) on ZeroGPU. API endpoint: /chat.",
    api_name="chat",
    flagging_mode="never",
    concurrency_limit=2,
)

if __name__ == "__main__":
    demo.queue(max_size=64).launch(ssr_mode=False)
