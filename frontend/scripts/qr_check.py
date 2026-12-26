"""Reads our QR codes with an independent reader:  npx vite-node scripts/qr_rows.ts | python scripts/qr_check.py"""
import json
import sys

import numpy as np
import zxingcpp

bad = 0
for code in json.load(sys.stdin):
    image = np.kron(np.pad(1 - np.array(code["rows"], dtype=np.uint8), 4, constant_values=1), np.ones((6, 6), dtype=np.uint8)) * 255
    found = [b.text for b in zxingcpp.read_barcodes(image)]
    bad += found != [code["text"]]
    print("ok " if found == [code["text"]] else "BAD", len(code["rows"]), code["text"][:50], "" if found == [code["text"]] else found)
sys.exit(bad)
