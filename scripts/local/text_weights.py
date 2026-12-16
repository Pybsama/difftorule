"""Create a text-only copy of the pinned Ollama Qwen3-VL 2B GGUF for llama.cpp b7836."""
import hashlib
import re
import struct
import sys
from pathlib import Path

source, destination = map(Path, sys.argv[1:])
expected = "ebabfa59b71a5b96e0281ec2994977e785284e0939807a99fc340dec3c6f10de"
digest = hashlib.sha256()
with source.open("rb") as model:
    for chunk in iter(lambda: model.read(1024 * 1024), b""):
        digest.update(chunk)
    if digest.hexdigest() != expected:
        raise ValueError("Unexpected model. Offsets apply only to the pinned GGUF.")
    model.seek(0)
    # The first 310 tensors are the 28 decoder blocks, output norm and tied embedding.
    # Vision tensors begin at relative offset 1100916736. No text tensor is requantized.
    header = model.read(6583616)
    end = header.index(b"v.blk.0.attn_k.bias") - 8
    header = header[:8] + struct.pack("<Q", 310) + header[16:end]
    # Use the Qwen3 text graph for 1D positions. Preserve the tokenizer and chat template.
    for name in [b"qwen3vl", *re.findall(rb"qwen3vl\.[a-z0-9_.]+", header)]:
        if name.startswith(b"qwen3vl.vision."):
            continue
        old = struct.pack("<Q", len(name)) + name
        new = name.replace(b"qwen3vl", b"qwen3", 1)
        header = header.replace(old, struct.pack("<Q", len(new)) + new, 1)
    with destination.open("xb") as out:
        out.write(header)
        out.write(bytes(-len(header) % 32))
        for _ in range(1100916736 // 1048576):
            out.write(model.read(1048576))
        out.write(model.read(1100916736 % 1048576))
