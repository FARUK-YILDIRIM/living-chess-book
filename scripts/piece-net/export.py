"""Packs trained weights for the app: python export.py net.pkl ../../src/vision/pieceNetWeights.ts"""
import base64
import pickle
import sys

import numpy as np

LAYERS = ('c1', 'b1', 'c2', 'b2', 'c3', 'b3', 'd1', 'e1', 'd2', 'e2')
HEAD = """// Made by scripts/piece-net from free piece sets. See ADR-0028. Do not edit by hand.
/** One layer's weights as signed bytes in base64, each to be multiplied by `scale`. */
export interface PackedLayer {
  scale: number;
  data: string;
}

export const PIECE_NET = {
"""

with open(sys.argv[1], 'rb') as file:
    params = pickle.load(file)
lines = []
for name in LAYERS:
    weights = np.asarray(params[name], np.float32)
    scale = float(np.abs(weights).max()) / 127 or 1.0
    packed = np.clip(np.round(weights / scale), -127, 127).astype(np.int8)
    lines.append(f"  {name}: {{ scale: {scale:.8g}, data: '{base64.b64encode(packed.tobytes()).decode()}' }},")
with open(sys.argv[2], 'w') as file:
    file.write(HEAD + '\n'.join(lines) + '\n} as const satisfies Record<string, PackedLayer>;\n')
