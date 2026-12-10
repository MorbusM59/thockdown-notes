"""Writes a short DSF (DSD64 stereo) file for the fallback decoder's tests:
two sines through a second-order sigma-delta modulator, since FFmpeg can
read DSD but not write it. Usage: makeDsf.py OUT SECONDS"""
import math
import struct
import sys

RATE = 2822400
BLOCK = 4096


def bits(freq, seconds):
    count = int(RATE * seconds)
    count -= count % (BLOCK * 8)
    i1 = i2 = 0.0
    out = bytearray(count // 8)
    for n in range(count):
        x = 0.5 * math.sin(2 * math.pi * freq * n / RATE) + 0.2 * math.sin(2 * math.pi * 3.7 * freq * n / RATE)
        y = 1.0 if i2 >= 0 else -1.0
        i1 += x - y
        i2 += i1 - y
        if y > 0:
            out[n // 8] |= 1 << (n % 8)
    return out


def main():
    path, seconds = sys.argv[1], float(sys.argv[2])
    left, right = bits(440.0, seconds), bits(660.0, seconds)
    data = bytearray()
    for at in range(0, len(left), BLOCK):
        data += left[at:at + BLOCK] + right[at:at + BLOCK]
    samples = len(left) * 8
    fmt = struct.pack('<4sQIIIIIIQII', b'fmt ', 52, 1, 0, 2, 2, RATE, 1, samples, BLOCK, 0)
    body = struct.pack('<4sQ', b'data', 12 + len(data)) + data
    total = 28 + len(fmt) + len(body)
    head = struct.pack('<4sQQQ', b'DSD ', 28, total, 0)
    with open(path, 'wb') as file:
        file.write(head + fmt + body)


main()
