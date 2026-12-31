"""Renders Jobee'sLair's PS5 home-screen backgrounds and writes them as the console reads them.

    python packaging/brand/make_home_art.py "<folder of covers>"      (from the repository root, with Pillow and numpy)

Hovering an app on the PS5 home screen shows sce_sys/pic0.dds behind it; pic1.dds is the splash until the app's first
frame. Each is a 3840x2160 BC7 texture in a DDS file with a DX10 header, one mip level, with a 1920x1080 PNG copy.

1.0.2: the background is the mark filled with games' covers (home_covers.py; the pictures are not in the repository). The
splash is plain black, as the entrance's first frame is, so the one runs into the other. BC7 is written by encode_bc7() below (mode 6: one subset, 7-bit endpoints with a p-bit, 4-bit indices, a
least-squares refit of the endpoints); Pillow cannot write BC7.
"""
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import home_covers  # noqa: E402

W, H = 3840, 2160
ROOT = Path(__file__).resolve().parents[2]

WEIGHTS = np.array([0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64], np.float32) / 64.0


def blocks_of(rgb):
    h, w, _ = rgb.shape
    b = rgb.reshape(h // 4, 4, w // 4, 4, 3).transpose(0, 2, 1, 3, 4).reshape(-1, 16, 3)
    return b.astype(np.float32)


def best_indices(px, e0, e1):
    """Index (0-15) of the nearest of the 16 colors between the endpoints, for every pixel of every block."""
    pal = e0[:, None, :] * (1 - WEIGHTS)[None, :, None] + e1[:, None, :] * WEIGHTS[None, :, None]  # n,16,3
    out = np.empty(px.shape[:2], np.uint8)
    for lo in range(0, len(px), 65536):
        sl = slice(lo, lo + 65536)
        d = ((px[sl, :, None, :] - pal[sl, None, :, :]) ** 2).sum(-1)  # n,16 pixels,16 palette
        out[sl] = d.argmin(-1)
    return out


def quantize(e):
    """Nearest 8-bit endpoint values a 7-bit field plus a p-bit can hold, choosing the p-bit that fits best.
    Returns (7-bit values n,3; p-bit n; reconstructed 8-bit values n,3)."""
    best = None
    for p in (0, 1):
        v7 = np.clip(np.rint((e - p) / 2.0), 0, 127)
        rec = v7 * 2 + p
        err = ((rec - e) ** 2).sum(-1)
        if best is None:
            best = (v7, np.full(len(e), p), rec, err)
        else:
            use = err < best[3]
            best = (np.where(use[:, None], v7, best[0]), np.where(use, p, best[1]), np.where(use[:, None], rec, best[2]),
                    np.minimum(err, best[3]))
    return best[0].astype(np.uint8), best[1].astype(np.uint8), best[2].astype(np.float32)


def encode_bc7(rgb):
    px = blocks_of(rgb)
    n = len(px)
    mean = px.mean(1, keepdims=True)
    cen = px - mean
    cov = np.einsum("nki,nkj->nij", cen, cen)
    # The principal axis: a few rounds of power iteration are plenty for 3x3.
    axis = np.tile(np.array([0.58, 0.58, 0.58], np.float32), (n, 1))
    for _ in range(6):
        axis = np.einsum("nij,nj->ni", cov, axis)
        axis /= np.linalg.norm(axis, axis=1, keepdims=True) + 1e-9
    proj = np.einsum("nki,ni->nk", cen, axis)
    e0 = mean[:, 0] + axis * proj.min(1, keepdims=True)
    e1 = mean[:, 0] + axis * proj.max(1, keepdims=True)
    for _ in range(3):  # quantise, index, then refit the endpoints to the indices by least squares
        q0, p0, r0 = quantize(np.clip(e0, 0, 255))
        q1, p1, r1 = quantize(np.clip(e1, 0, 255))
        idx = best_indices(px, r0, r1)
        w = WEIGHTS[idx]  # n,16
        a = ((1 - w) ** 2).sum(1)
        b = ((1 - w) * w).sum(1)
        c = (w ** 2).sum(1)
        det = a * c - b * b
        ok = np.abs(det) > 1e-6
        r_a = np.einsum("nk,nkc->nc", 1 - w, px)
        r_b = np.einsum("nk,nkc->nc", w, px)
        s0 = (c[:, None] * r_a - b[:, None] * r_b) / np.where(ok, det, 1)[:, None]
        s1 = (a[:, None] * r_b - b[:, None] * r_a) / np.where(ok, det, 1)[:, None]
        e0 = np.where(ok[:, None], s0, e0)
        e1 = np.where(ok[:, None], s1, e1)
    q0, p0, r0 = quantize(np.clip(e0, 0, 255))
    q1, p1, r1 = quantize(np.clip(e1, 0, 255))
    idx = best_indices(px, r0, r1)
    # The first pixel's index keeps its top bit clear; when it is 8 or more, swap the endpoints and mirror the indices.
    swap = idx[:, 0] >= 8
    q0, q1 = np.where(swap[:, None], q1, q0), np.where(swap[:, None], q0, q1)
    p0, p1 = np.where(swap, p1, p0), np.where(swap, p0, p1)
    idx = np.where(swap[:, None], 15 - idx, idx).astype(np.uint64)

    lo = np.zeros(n, np.uint64)
    hi = np.zeros(n, np.uint64)
    pos = 0

    def put(value, bits):
        nonlocal pos
        value = value.astype(np.uint64) if isinstance(value, np.ndarray) else np.uint64(value)
        if pos < 64:
            lo[:] |= value << np.uint64(pos)
            spill = pos + bits - 64
            if spill > 0:
                hi[:] |= value >> np.uint64(bits - spill)
        else:
            hi[:] |= value << np.uint64(pos - 64)
        pos += bits

    put(64, 7)  # mode 6: six zero bits then a one
    for c in range(3):
        put(q0[:, c], 7)
        put(q1[:, c], 7)
    put(np.full(n, 127, np.uint8), 7)  # alpha endpoints: 255 with the p-bits both set
    put(np.full(n, 127, np.uint8), 7)
    put(np.where(True, 1, 0) * np.ones(n, np.uint8), 1)
    put(np.ones(n, np.uint8), 1)
    for k in range(16):
        put(idx[:, k], 3 if k == 0 else 4)
    assert pos == 128, pos
    # Colour p-bits are what the alpha p-bits above stand for: mode 6 has one p-bit per endpoint, shared by all four
    # channels, so the colour endpoints must be reconstructed with p = 1.
    return lo, hi, (p0, p1)


def encode_forced(rgb):
    """Mode 6 needs one p-bit per endpoint for colour and alpha together. Alpha is always 255, which needs both p-bits
    set, so the colour endpoints are fitted with p = 1 (odd 8-bit values: 7 bits of precision per channel)."""
    global quantize
    saved = quantize

    def odd_only(e):
        v7 = np.clip(np.rint((e - 1) / 2.0), 0, 127)
        return v7.astype(np.uint8), np.ones(len(e), np.uint8), (v7 * 2 + 1).astype(np.float32)

    quantize = odd_only
    try:
        lo, hi, _ = encode_bc7(rgb)
    finally:
        quantize = saved
    return lo, hi


def dds_header(template):
    return template


HEADER = bytes.fromhex(
    "444453207c000000071" "00a0070080000000f000090" "7e0001000000010000000000000000000000000000000000000000000000"
    "0000000000000000000000000000000000000020000000040000004458313000000000000000000000000000000000000000000010"
    "00000000000000000000000000000000000000006200000003000000000000000100000001000000")


def write_dds(path, rgb):
    lo, hi = encode_forced(rgb)
    data = np.empty((len(lo), 2), "<u8")
    data[:, 0], data[:, 1] = lo, hi
    # The same 148 bytes PS5SX2 and ProsperoStore carry: DDS + DX10 header, BC7_UNORM, 3840x2160, one mip.
    header = bytearray(148)
    header[0:4] = b"DDS "
    struct.pack_into("<7I", header, 4, 124, 0x000A1007, H, W, W * H, 1, 1)
    struct.pack_into("<2I", header, 76, 32, 4)
    header[84:88] = b"DX10"
    struct.pack_into("<I", header, 108, 0x1000)
    struct.pack_into("<5I", header, 128, 98, 3, 0, 1, 1)
    Path(path).write_bytes(bytes(header) + data.tobytes())


def main():
    sce = ROOT / "app/sce_sys"
    for name in ("pic0", "pic1"):
        image = home_covers.picture(sys.argv[1], (W, H)) if name == "pic0" else Image.new("RGB", (W, H))
        write_dds(sce / f"{name}.dds", np.asarray(image))
        image.resize((1920, 1080), Image.LANCZOS).save(sce / f"{name}.png", optimize=True)
        print("wrote", f"app/sce_sys/{name}.dds", f"app/sce_sys/{name}.png")


if __name__ == "__main__":
    main()
