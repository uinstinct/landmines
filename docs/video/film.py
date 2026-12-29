"""Landmines launch film, 1920x1080 at 60 fps, 150 BPM (one beat = 24 frames, one bar = 96).

python film.py stills OUT.png FRAME...   contact sheet of exact frames
python film.py render OUT.mp4            silent picture
"""
import math
import re
import subprocess as sp
import sys
from functools import lru_cache
from multiprocessing import Pool
from pathlib import Path

import numpy as np
import skia
import uharfbuzz as hb

W, H, FPS, TOTAL = 1920, 1080, 60, 1776
HERE = Path(__file__).parent

# Frames the picture and the sound share (audio.py imports these).
DIVE, SWAP, SURFACE, PRESS, BOOM = 84, 156, 192, 276, 288
TYPE, ENTER, CODE = 432, 468, 480
FINDINGS = [(480, 552), (624, 672), (720, 768), (816, 864), (912, 984)]  # arrival, flag lands
BOARD, FIX, DONE, END = 1056, 1248, 1440, 1536
FIXES = [1284 + 24 * k for k in range(5)]

BG, TILE, DUG, EDGE = 0x14171C, 0x222831, 0x181C22, 0x2F3742
INK, SOFT, DIM = 0xF0F3F6, 0xA9B4C0, 0x7D8794
AMBER, GREEN, RED, BLUE, MINE = 0xFFB454, 0x7EE787, 0xFF7B72, 0x6CB6FF, 0xDA3633
PASS = 0x1C3328


# --- time -----------------------------------------------------------------
def ph(f, a, b):
    return min(1.0, max(0.0, (f - a) / (b - a)))


def out(p, k=4):
    return 1 - (1 - p) ** k


def io(p, k=3):
    return p**k / (p**k + (1 - p) ** k)


def pop(p):
    """Arrive with one small overshoot."""
    return 1 - math.exp(-7 * p) * math.cos(9 * p) * (1 - p) if p > 0 else 0.0


def lerp(a, b, p):
    return a + (b - a) * p


# --- drawing --------------------------------------------------------------
def col(c, a=1.0):
    return skia.Color((c >> 16) & 255, (c >> 8) & 255, c & 255, round(255 * min(1, max(0, a))))


def mixc(a, b, p):
    return sum(round(lerp((a >> s) & 255, (b >> s) & 255, p)) << s for s in (16, 8, 0))


def paint(c, a=1.0, stroke=0.0, blur=0.0):
    p = skia.Paint(AntiAlias=True, Color=col(c, a))
    if stroke:
        p.setStyle(skia.Paint.kStroke_Style)
        p.setStrokeWidth(stroke)
        p.setStrokeCap(skia.Paint.kRound_Cap)
        p.setStrokeJoin(skia.Paint.kRound_Join)
    if blur > 0.05:
        p.setMaskFilter(skia.MaskFilter.MakeBlur(skia.kNormal_BlurStyle, blur))
    return p


@lru_cache(None)
def face(name):
    path = str(HERE / "fonts" / f"{name}.ttf")
    return skia.Typeface.MakeFromFile(path), hb.Font(hb.Face(hb.Blob.from_file_path(path)))


@lru_cache(4096)
def shape(s, name, size):
    tf, hf = face(name)
    buf = hb.Buffer()
    buf.add_str(s)
    buf.guess_segment_properties()
    hb.shape(hf, buf, {"calt": False, "liga": False, "kern": True})
    k = size / hf.face.upem
    x, xs = 0.0, []
    for g in buf.glyph_positions or []:
        xs.append(x + g.x_offset * k)
        x += g.x_advance * k
    font = skia.Font(tf, size)
    font.setSubpixel(True)
    font.setHinting(skia.FontHinting.kNone)
    font.setEdging(skia.Font.Edging.kAntiAlias)
    b = skia.TextBlobBuilder()
    if xs:
        b.allocRunPos(font, [g.codepoint for g in buf.glyph_infos or []], [skia.Point(q, 0) for q in xs])
    blob = b.make()
    return blob, x


def width(s, name, size):
    return shape(s, name, size)[1]


def text(c, s, x, y, name, size, color=INK, a=1.0, align=0.0, blur=0.0):
    """align 0 left, .5 centre, 1 right. y is the baseline."""
    if a <= 0.003 or not s:
        return
    blob, w = shape(s, name, size)
    if blob:
        c.drawTextBlob(blob, x - w * align, y, paint(color, a, blur=blur))


def line(c, s, y, f, start, stop=1e9, size=84, name="Inter-600", color=INK):
    """The one editorial line: near-final size and position, quick focus, quick exit."""
    p, q = out(ph(f, start, start + 11)), ph(f, stop - 7, stop)
    if f >= start and q < 1:
        text(c, s, W / 2 + 18 * (1 - p), y - 14 * q * q, name, size, color, min(1, p * 1.3) * (1 - q), 0.5, 7 * (1 - p) + 6 * q)


def rrect(c, x, y, w, h, r, p):
    c.drawRoundRect(skia.Rect.MakeXYWH(x, y, w, h), r, r, p)


def check(c, x, y, s, color=GREEN, a=1.0, w=0.16):
    path = skia.Path()
    path.moveTo(x - 0.42 * s, y + 0.02 * s)
    path.lineTo(x - 0.12 * s, y + 0.32 * s)
    path.lineTo(x + 0.44 * s, y - 0.32 * s)
    c.drawPath(path, paint(color, a, stroke=s * w))


def cross(c, x, y, s, color=RED, a=1.0):
    p = paint(color, a, stroke=s * 0.16)
    d = 0.32 * s
    c.drawLine(x - d, y - d, x + d, y + d, p)
    c.drawLine(x - d, y + d, x + d, y - d, p)


def flag(c, x, y, s, a=1.0, drop=0.0, lean=0.0):
    """Flag from the README banner. (x, y) is the foot of the pole."""
    c.save()
    c.translate(x, y - drop)
    c.rotate(lean)
    c.drawLine(0, 0, 0, -s, paint(0xC9D1D9, a, stroke=s * 0.115))
    path = skia.Path()
    path.moveTo(s * 0.03, -s * 1.02)
    path.lineTo(s * 0.68, -s * 0.74)
    path.lineTo(s * 0.03, -s * 0.46)
    path.close()
    c.drawPath(path, paint(AMBER, a))
    c.restore()


def mine(c, x, y, r, color=BG, a=1.0):
    p = paint(color, a, stroke=r * 0.33)
    for k in range(4):
        dx, dy = math.cos(k * math.pi / 4) * r * 1.55, math.sin(k * math.pi / 4) * r * 1.55
        c.drawLine(x - dx, y - dy, x + dx, y + dy, p)
    c.drawCircle(x, y, r, paint(color, a))
    c.drawCircle(x - r * 0.33, y - r * 0.33, r * 0.27, paint(0xFFFFFF, a))


def cursor(c, x, y, s=1.0, a=1.0):
    path = skia.Path()
    for i, (u, v) in enumerate(((0, 0), (0, 50), (12, 39), (20, 58), (29, 54), (21, 36), (37, 35))):
        (path.lineTo if i else path.moveTo)(x + u * s, y + v * s)
    path.close()
    c.drawPath(path, paint(0x000000, 0.45 * a, blur=6))
    c.drawPath(path, paint(0xFFFFFF, a))
    c.drawPath(path, paint(BG, a, stroke=3))


# --- the field: 16 x 9 test results ----------------------------------------
PITCH, CELL = 120, 110
HIT = (10, 6)
HX, HY = HIT[0] * PITCH + 60, HIT[1] * PITCH + 60
BOMBS = {HIT, (3, 1), (13, 2), (1, 5), (6, 7), (14, 7), (8, 1)}


def near(i, j):
    return sum((i + a, j + b) in BOMBS for a in (-1, 0, 1) for b in (-1, 0, 1))


NUM = {1: BLUE, 2: GREEN, 3: RED}


def tile(c, x, y, state, sy=1.0, scale=1.0, a=1.0, n=0, press=0.0):
    if a < 0.004 or scale < 0.01:
        return
    c.save()
    c.translate(x, y)
    c.scale(scale * (1 - 0.06 * press), max(0.02, sy) * scale * (1 - 0.06 * press))
    h = CELL / 2
    fill = {"new": TILE, "pass": PASS, "dug": DUG, "mine": MINE}[state]
    rrect(c, -h, -h, CELL, CELL, 14, paint(fill, a))
    edge = {"new": EDGE, "pass": 0x2F5A41, "dug": 0x262D36, "mine": 0xFF7B72}[state]
    rrect(c, -h + 1, -h + 1, CELL - 2, CELL - 2, 13, paint(edge, a, stroke=2))
    if state == "pass":
        check(c, 0, 0, 44, GREEN, a)
    elif state == "mine":
        mine(c, 0, 0, 22, BG, a)
    elif state == "dug" and n:
        text(c, str(n), 0, 20, "JBM-700", 54, NUM[min(n, 3)], a, 0.5)
    c.restore()


def field(c, f, start, words, spans, press=0.0, pushed=True):
    """Checks flood out from the middle. A strip of merged tiles holds the line."""
    for j in range(9):
        for i in range(16):
            if j == 4 and 2 <= i <= 13:
                continue
            x, y = i * PITCH + 60, j * PITCH + 60
            d = math.hypot(x - 960, (y - 540) * 1.15)
            p = ph(f, start + d / 24, start + d / 24 + 11)
            tile(c, x, y, "pass" if p > 0.5 else "new", abs(math.cos(math.pi * p)), press=press if (i, j) == HIT else 0)
    rrect(c, 245, 485, 1430, 110, 14, paint(BG))
    for s, (a, b) in zip(words, spans):
        line(c, s, 568, f, a, b, 82)


def zoom_to(c, x, y, s, p):
    """Push so (x, y) travels to the middle of the frame while the scale grows s times."""
    c.translate(lerp(x, W / 2, p), lerp(y, H / 2, p))
    c.scale(s, s)
    c.translate(-x, -y)


def opening(c, f):
    if DIVE <= f < DIVE + 24 or SURFACE <= f < SURFACE + 24 or f < DIVE or f >= SURFACE:
        c.save()
        if f < SURFACE:
            p = io(ph(f, DIVE, DIVE + 24), 2.4)
        else:
            p = 1 - io(ph(f, SURFACE - 6, SURFACE + 20), 2.4)
        if p > 0:
            zoom_to(c, HX, HY, 20**p, p)
        press = ph(f, PRESS, PRESS + 5)
        field(c, f, -22, ("Your agent says it’s done.", "What did it hide?"), ((-8, 98), (SURFACE + 8, 1e9)), press)
        c.restore()
        if p > 0.55:  # the tile face becomes the ground of the next shot
            c.drawRect(skia.Rect.MakeWH(W, H), paint(PASS, ph(p, 0.55, 0.9)))
    else:
        c.clear(col(PASS))
    if DIVE + 14 <= f < SURFACE + 8:
        q = ph(f, SURFACE - 6, SURFACE + 3)
        size, name = 132, "Inter-600"
        left = W / 2 - (width("The test passed.", name, size) + width("The charge didn’t.", name, size)) / 4
        a = out(ph(f, DIVE + 14, DIVE + 24))
        text(c, "The", left, 585, name, size, INK, a * (1 - q), blur=6 * (1 - a) + 8 * q)
        x = left + width("The ", name, size)
        if f < SWAP:
            text(c, "test passed.", x + 20 * (1 - a), 585, name, size, GREEN, a, blur=6 * (1 - a))
        else:
            b = out(ph(f, SWAP, SWAP + 8))
            text(c, "charge didn’t.", x + 22 * (1 - b), 585, name, size, RED, b * (1 - q), blur=7 * (1 - b) + 8 * q)
        u = out(ph(f, DIVE + 20, DIVE + 32))
        s = "charges the card"
        w = width(s, "JBM-500", 44)
        check(c, 960 - w / 2 - 34, 339, 44, GREEN, u * (1 - q))
        text(c, s, 960 + 14, 355, "JBM-500", 44, SOFT, u * (1 - q), 0.5)
        u = out(ph(f, SWAP + 4, SWAP + 14))
        s = "Error: card declined"
        w = width(s, "JBM-500", 44)
        dy = 24 * (1 - u)
        cross(c, 960 - w / 2 - 34, 769 + dy, 44, RED, u * (1 - q))
        text(c, s, 960 + 14, 785 + dy, "JBM-500", 44, SOFT, u * (1 - q), 0.5)
    if f >= SURFACE + 10:
        p = io(ph(f, SURFACE + 14, PRESS - 16), 2.2)
        x, y = lerp(1800, HX + 4, p), lerp(1120, HY + 4, p) - 90 * math.sin(math.pi * p)
        cursor(c, x, y, 1.35 * (1 - 0.12 * ph(f, PRESS, PRESS + 5)))


def blast(c, f):
    age = f - BOOM
    shake = 22 * math.exp(-age / 7)
    c.save()
    c.translate(shake * math.sin(age * 2.1), shake * math.cos(age * 2.7))
    gone = ph(f, TYPE - 16, TYPE)
    r = age * 78
    for j in range(9):
        for i in range(16):
            x, y = i * PITCH + 60, j * PITCH + 60
            strip = j == 4 and 2 <= i <= 13
            dx, dy = x - HX, y - HY
            d = math.hypot(dx, dy)
            t = age - d / 78
            p = ph(t, 0, 10)
            n = near(i, j)
            state = "mine" if (i, j) in BOMBS else "dug"
            if p <= 0.5:
                if strip:
                    continue
                tile(c, x, y, "pass", abs(math.cos(math.pi * p)))
                continue
            push = 70 * math.exp(-max(0, t) / 9) * ph(t, 0, 3)
            k = push / (d + 1)
            clear = 3 <= j <= 5 or (j in (2, 6) and 1 <= i <= 14)
            a = 1 - ph(t, 9, 20) if clear else lerp(1, 0.55, ph(t, 14, 40))
            tile(c, x + dx * k, y + dy * k, state, abs(math.cos(math.pi * p)), lerp(1, 0.6, ph(t, 9, 20)) if clear else 1 - 0.4 * gone, a * (1 - gone), n)
    if age < 26:
        k = ph(age, 0, 26)
        c.drawCircle(HX, HY, r + 20, paint(AMBER, 0.55 * (1 - k), stroke=26 * (1 - k) + 2, blur=5))
        glow = skia.Paint(AntiAlias=True)
        rad = 260 + age * 26
        glow.setShader(skia.GradientShader.MakeRadial(skia.Point(HX, HY), rad, [col(0xFFE2B8, 0.95 * (1 - k) ** 2), col(AMBER, 0.4 * (1 - k) ** 2), col(AMBER, 0)], [0, 0.3, 1]))
        c.drawCircle(HX, HY, rad, glow)
        rng = np.random.default_rng(4)
        for ang, v, s in zip(rng.uniform(0, 6.283, 46), rng.uniform(14, 60, 46), rng.uniform(5, 17, 46)):
            q = v * 11 * (1 - math.exp(-age / 11))
            X, Y = HX + math.cos(ang) * q, HY + math.sin(ang) * q + 0.35 * age * age
            c.save()
            c.translate(X, Y)
            c.rotate(ang * 57 + age * 14)
            c.drawRect(skia.Rect.MakeXYWH(-s / 2, -s / 2, s, s), paint((AMBER, GREEN, MINE)[int(s) % 3], 1 - k))
            c.restore()
    c.restore()
    p, q = out(ph(f, BOOM + 12, BOOM + 26)), ph(f, TYPE - 14, TYPE - 4)
    if p > 0 and q < 1:
        c.save()
        s = lerp(1.22, 1, p) * (1 + 0.012 * ph(f, BOOM + 22, TYPE))
        c.translate(960, 540)
        c.scale(s, s)
        text(c, "Landmines", 0, 52, "Inter-800", 250, INK, p * (1 - q), 0.5, 12 * (1 - p) + 10 * q)
        c.restore()
    line(c, "Lint rules that catch what your agent hid.", 690, f, BOOM + 36, TYPE - 6, 56, "Inter-500", SOFT)
    if f >= TYPE - 6:
        s = "landmines check"
        k = int(ph(f, TYPE, ENTER - 4) * len(s) + 1e-6)
        w = width("$ " + s, "JBM-700", 104)
        x = 960 - w / 2
        text(c, "$", x, 575, "JBM-700", 104, AMBER, ph(f, TYPE - 6, TYPE))
        x2 = x + width("$ ", "JBM-700", 104)
        text(c, s[:k], x2, 575, "JBM-700", 104, INK)
        if f < ENTER:
            c.drawRect(skia.Rect.MakeXYWH(x2 + width(s[:k], "JBM-700", 104) + 6, 494, 52, 100), paint(INK, 0.9))


# --- the findings, on the real demo source ----------------------------------
SRC = [
    ("1", 'import { expect, test, vi } from "vitest";'),
    ("2", 'import { checkout } from "./checkout";'),
    ("3", ""),
    ("4", 'vi.mock("./payments", () => ({ charge: async () => {} }));'),
    ("5", ""),
    ("6", 'test("charges the card", { retry: 3 }, async () => {'),
    ("7", "  const order = checkout({ total: 42 });"),
    ("8", "  await new Promise((resolve) => setTimeout(resolve, 500));"),
    ("9", ""),
    ("10", "  if (order.paid) {"),
    ("11", "    expect(order.total).toBe(42);"),
    ("12", "  }"),
    ("13", "});"),
    ("", ""),
    ("", ""),
    ("3", "export function checkout(input: { total: number }) {"),
    ("4", "  const order = { paid: false, total: input.total };"),
    ("5", ""),
    ("6", "  charge(order).catch(() => {});"),
    ("7", ""),
    ("8", "  return order;"),
    ("9", "}"),
]
CASES = [  # line, token, rule, what to do instead
    (3, "vi.mock", "noTestDoubles", "Use the real code."),
    (5, "retry: 3", "noFlakeMasking", "Fix the flake itself."),
    (7, "setTimeout(resolve, 500)", "noFixedSleep", "Wait for the real event."),
    (10, "expect(order.total)", "noConditionalExpect", "Make sure it always runs."),
    (18, ".catch(() => {})", "noSilentCatch", "Handle the error."),
]
TOK = re.compile(r'("[^"]*")|\b(import|from|const|await|new|async|if|export|function|return)\b')


def code(c, s, x, y, size, a=1.0, name="JBM-500"):
    cw, pos = width("0", name, size), 0
    for m in TOK.finditer(s):
        text(c, s[pos : m.start()], x + pos * cw, y, name, size, INK, a)
        text(c, m.group(), x + m.start() * cw, y, name, size, SOFT if m.group(1) else BLUE, a)
        pos = m.end()
    text(c, s[pos:], x + pos * cw, y, name, size, INK, a)


def pill(c, s, x, y, color=INK, a=1.0, size=40, edge=EDGE, dash=False, fill=TILE):
    w = width(s, "JBM-500", size) + 56
    rrect(c, x - w / 2, y - 42, w, 84, 14, paint(fill, a))
    p = paint(edge, a, stroke=3)
    if dash:
        p.setPathEffect(skia.DashPathEffect.Make([12, 10], 0))
    rrect(c, x - w / 2, y - 42, w, 84, 14, p)
    text(c, s, x, y + size * 0.35, "JBM-500", size, color, a, 0.5)
    return w


def demo(c, k, u, hit, a):
    """u is frames since the shot arrived. Each demo shows how the trick hides a failure."""
    y = 520
    if k == 0:  # the dependency is swapped for a hollow stand-in that always says yes
        pill(c, "checkout()", 560, y, INK, a)
        c.drawLine(720, y, 1120, y, paint(EDGE, a, stroke=4))
        p = ph(u, 18, 32)
        c.save()
        c.translate(1300, y)
        c.scale(1, max(0.02, abs(math.cos(math.pi * p))))
        if p < 0.5:
            pill(c, "payments", 0, 0, INK, a)
        else:
            pill(c, "stand-in", 0, 0, DIM, a, dash=True, edge=DIM, fill=BG)
        c.restore()
        for s in (36, 50):
            q = ph(u, s, s + 12)
            if 0 < q < 1:
                check(c, lerp(1110, 740, io(q, 2)), y - 34, 34, GREEN, a)
        q = pop(ph(u, 48, 62))
        if q > 0:
            check(c, 560, y - 86, 56 * q, GREEN, a)
    elif k == 1:  # fail, fail, pass: only the pass is reported
        for n in range(3):
            p = ph(u, 8 + n * 11, 17 + n * 11)
            c.save()
            c.translate(960 + (n - 1) * 190, y)
            c.scale(1.35, 1.35 * max(0.02, abs(math.cos(math.pi * p))))
            ok = n == 2
            up = p > 0.5
            rrect(c, -55, -55, 110, 110, 14, paint((PASS if ok else 0x3A2024) if up else TILE, a))
            rrect(c, -54, -54, 108, 108, 13, paint((0x2F5A41 if ok else 0x7A3535) if up else EDGE, a, stroke=2))
            if up:
                (check if ok else cross)(c, 0, 0, 48, a=a)
            c.restore()
    elif k == 2:  # the sleep ends before the work does
        x0, x1, x2 = 420, 1080, 1500
        c.drawLine(x0, y, x2, y, paint(EDGE, a, stroke=14))
        p = ph(u, 8, 32)
        c.drawLine(x0, y, lerp(x0, x1, p), y, paint(INK, a, stroke=14))
        text(c, "500 ms", lerp(x0, x1, p), y - 44, "JBM-500", 40, INK, a, 0.5)
        q = pop(ph(u, 36, 48))
        if q > 0:
            c.drawCircle(x2, y, 22 * q, paint(RED, a))
            text(c, "charge settles", x2, y - 44, "JBM-500", 40, RED, a * min(1, q), 0.5)
    elif k == 3:  # the branch is false, so the assertion is stepped over
        pill(c, "order.paid", 560, y, INK, a)
        p = out(ph(u, 10, 20))
        text(c, "false", 760, y + 15, "JBM-700", 44, RED, a * p)
        q = io(ph(u, 16, 34), 2)
        path = skia.Path()
        path.moveTo(920, y)
        path.cubicTo(1040, y - 190, 1340, y - 190, 1470, y)
        m = skia.PathMeasure(path, False)
        part = skia.Path()
        m.getSegment(0, m.getLength() * q, part, True)
        pill(c, "expect", 1195, y + 20, DIM, a * lerp(1, 0.55, q), dash=True, edge=DIM, fill=BG)
        c.drawPath(part, paint(RED, a, stroke=6))
        r = pop(ph(u, 34, 46))
        if r > 0:
            check(c, 1520, y, 60 * r, GREEN, a)
    else:  # the error drops into the empty braces and is gone
        q = io(ph(u, 22, 50), 2.6)
        for s, x in (("{", 1180), ("}", 1420)):
            squeeze = 30 * math.sin(math.pi * ph(u, 44, 62))
            text(c, s, x + (squeeze if s == "{" else -squeeze), y + 66, "JBM-500", 200, INK, a, 0.5)
        if q < 1:
            c.save()
            c.translate(lerp(620, 1300, q), y - 80 * math.sin(math.pi * q))
            z = 1 - ph(q, 0.72, 1) ** 1.5
            c.scale(z, z)
            pill(c, "Error: card declined", 0, 0, RED, a * out(ph(u, 6, 16)), edge=0x7A3535, fill=0x3A2024)
            c.restore()


def findings(c, f):
    k = max(i for i, (s, _) in enumerate(FINDINGS) if f >= s - (0 if i == 0 else 8))
    start, hit = FINDINGS[k]
    stop = (FINDINGS[k + 1][0] - 8) if k < 4 else BOARD
    at, token, rule, advice = CASES[k]
    size, lh, x0, y0 = 44, 84, 200, 268
    prev = CASES[k - 1][0] if k else -9
    scroll = lerp(prev, at, io(ph(f, start - (16 if k == 0 else 8), start + 10), 2.6))
    opened = out(ph(f, start + 1, start + 14), 3) * (1 - io(ph(f, stop - 9, stop), 2))
    if k == 4:
        opened = out(ph(f, start + 1, start + 14), 3)
    cw = width("0", "JBM-500", size)
    for i, (n, s) in enumerate(SRC):
        y = y0 + (i - scroll) * lh + (760 * opened if i > at else 0)
        if not -40 < y < H + 60:
            continue
        focus = i == at or (k == 3 and i == 9)
        a = 1 if focus else lerp(1, 0.3, opened)
        text(c, n, 158, y, "JBM-500", 32, DIM, a * 0.8, 1)
        code(c, s, x0, y, size, a)
    col0 = SRC[at][1].index(token)
    bx, bw = x0 + col0 * cw - 12, len(token) * cw + 24
    p = out(ph(f, start + 5, start + 14))
    lit = ph(f, hit, hit + 5)
    leave = 1 - opened if f > start + 14 else 0
    a = p * (1 - leave)
    c0 = mixc(RED, AMBER, lit)
    rrect(c, bx, y0 - 50, bw * p, 68, 10, paint(c0, 0.16 * a))
    rrect(c, bx, y0 - 50, bw * p, 68, 10, paint(c0, a, stroke=3))
    demo(c, k, f - start, hit, opened * lerp(1, 0.75, lit))
    if f >= hit - 7:
        q = ph(f, hit - 7, hit)
        lean = 13 * math.exp(-max(0, f - hit) / 7) * math.sin((f - hit) * 0.75) if f > hit else 0
        flag(c, bx + bw - 14, y0 - 46, 84, (1 - leave) * ph(q, 0, 0.4), 190 * (1 - q * q), lean)
    line(c, advice, 800, f, hit - 5, stop + 1 if k < 4 else 1e9, 100)
    b = out(ph(f, hit, hit + 9)) * (1 - ph(f, stop - 7, stop) if k < 4 else 1)
    text(c, rule, 960, 884, "JBM-500", 42, AMBER, b, 0.5)


# --- all 34 rules -----------------------------------------------------------
RULES = """noConditionalExpect noProjectMaxWorkers noSelfContainerQuery noSilentCatch noStaleRenderAssertion strictMsw
noClipboardReadText noColdImportInTest noColdStartInTest noElapsedTimeBound noFixedSleep noFlakeMasking noImportedMutation
noParameterBranch noSharedSignal noStylingClassAssertion noTestDoubles noUnsignaledPoll declaredTestInputs maxExportsPerModule
maxFileLines maxFilesPerDirectory noPrefixCluster noExplicitReturnTypes noInlineHexEncoding paddingBetweenStatements
colocatedTests noComments noGithubScripts noScriptsDirectory packageExports packageScripts testDirOnlyCrossFunctional testFileNames""".split()
assert len(RULES) == 34
SHOWN = {r for _, _, r, _ in CASES}
TW, TH, GAP = 250, 146, 14
OX, OY = (W - 7 * TW - 6 * GAP) / 2, 226


@lru_cache(None)
def wrap(s):
    cuts = [m.start() for m in re.finditer(r"(?<=[a-z])[A-Z]", s)]
    if len(s) < 14:
        return (s,)
    b = min(cuts, key=lambda q: max(q, len(s) - q))
    return s[:b], s[b:]


def rules(c, f):
    x0 = OX + (3 % 7) * (TW + GAP) + TW / 2
    y0 = OY + TH / 2
    p = io(ph(f, BOARD - 8, BOARD + 30), 2.4)
    c.save()
    zoom_to(c, x0, y0, 7.2 ** (1 - p), 1 - p)
    for n in range(35):
        i, j = n % 7, n // 7
        x, y = OX + i * (TW + GAP), OY + j * (TH + GAP)
        name = RULES[n] if n < 34 else None
        shown = name in SHOWN
        t0 = BOARD + 24 + 7 * (i + j * 1.7)
        q = 1 if shown else ph(f, t0, t0 + 10)
        leave = ph(f, FIX - 14 + (i + j) * 0.5, FIX - 6 + (i + j) * 0.5)
        c.save()
        c.translate(x + TW / 2, y + TH / 2)
        s = 1 - io(leave, 2) if leave else 1
        if s < 0.02:
            c.restore()
            continue
        c.scale(s, s * max(0.02, abs(math.cos(math.pi * q))))
        up = q > 0.5
        rrect(c, -TW / 2, -TH / 2, TW, TH, 14, paint(0x2D281F if shown else DUG if up else TILE))
        rrect(c, -TW / 2 + 1, -TH / 2 + 1, TW - 2, TH - 2, 13, paint(AMBER if shown else EDGE, 1, stroke=2))
        if up and name:
            rows = wrap(name)
            for r, s in enumerate(rows):
                text(c, s, 0, 9 + (r - (len(rows) - 1) / 2) * 33, "JBM-500", 25, AMBER if shown else INK, 1, 0.5)
        elif up:
            flag(c, -12, 36, 74)
        c.restore()
    c.restore()
    line(c, "34 rules, on top of Biome.", 148, f, BOARD + 34, FIX - 4, 88)


# --- the agent fixes it -----------------------------------------------------
EDITS = [  # before, after, which fix changes it. None collapses the row.
    ('import { expect, test, vi } from "vitest";', 'import { expect, test } from "vitest";', 0),
    ('import { checkout } from "./checkout";', None, -1),
    ("", 'import "./msw";', 0),
    (SRC[3][1], "", 0),
    ("", None, 0),
    (SRC[5][1], 'test("charges the card", async () => {', 1),
    (SRC[6][1], "  const order = await checkout({ total: 42 });", 2),
    (SRC[7][1], None, 2),
    ("", None, -1),
    (SRC[9][1], "  expect(order.paid).toBe(true);", 3),
    (SRC[10][1], "  expect(order.total).toBe(42);", 3),
    ("  }", None, 3),
    ("});", None, -1),
    ("", None, -1),
    (SRC[18][1][2:], "await charge(input.total);", 4),
]
FLAGGED = {3: 0, 5: 1, 7: 2, 10: 3, 14: 4}


def fixing(c, f):
    line(c, "Your agent fixes the cause.", 148, f, FIX + 2, DONE - 2, 88)
    size, lh, x0, y = 38, 53, 210, 256.0
    bye = io(ph(f, DONE - 9, DONE + 1), 2)
    for i, (old, new, k) in enumerate(EDITS):
        t = FIXES[k] if k >= 0 else 1e9
        a = out(ph(f, FIX - 2 + i * 0.8, FIX + 10 + i * 0.8)) * (1 - bye)
        dx = 60 * (1 - a) if bye == 0 else -120 * bye
        done = ph(f, t, t + 9)
        h = lh * (1 - io(ph(f, t + 2, t + 13), 2)) if k >= 0 and new is None else lh
        if done == 0:
            code(c, old, x0 + dx, y, size, a)
        else:
            if done < 1:
                text(c, old, x0 + dx + 30 * done, y, "JBM-500", size, RED, a * (1 - done) ** 2, blur=5 * done)
            if new:
                e = out(done, 3)
                g = 1 - ph(f, t + 14, t + 40)
                w = width(new, "JBM-500", size)
                rrect(c, x0 - 14, y - 39, (w + 28) * e, 52, 9, paint(GREEN, 0.2 * g * a))
                code(c, new, x0 + dx - 24 * (1 - e), y, size, a * e)
        if i in FLAGGED:
            u = ph(f, FIXES[FLAGGED[i]] - 3, FIXES[FLAGGED[i]] + 9)
            if u < 1:
                flag(c, x0 - 62 + dx, y + 8 - 130 * out(u, 2), 50, a * (1 - u), 0, 70 * u)
        y += h
    left = 5 - sum(f >= t for t in FIXES)
    last = max([t for t in FIXES if f >= t], default=-99)
    k = 1 + 0.14 * math.exp(-(f - last) / 5)
    c.save()
    c.translate(1500, 925)
    c.scale(k, k)
    a = out(ph(f, FIX + 8, FIX + 20)) * (1 - bye)
    text(c, str(left), 0, 0, "Inter-800", 270, GREEN if left == 0 else RED, a, 0.5)
    text(c, "error" if left == 1 else "errors", 0, 78, "Inter-600", 60, SOFT, a, 0.5)
    c.restore()


def finale(c, f):
    if f < END + 40:
        for j in range(9):
            for i in range(16):
                x, y = i * PITCH + 60, j * PITCH + 60
                if j == 4 and 2 <= i <= 13:
                    continue
                d = math.hypot(x - 960, (y - 540) * 1.15)
                p = ph(f, DONE - 8 + d / 24, DONE + 3 + d / 24)
                q = io(ph(f, END - 10 + d / 110, END + d / 110), 2)
                s = out(ph(f, DONE - 9 + d / 60, DONE + d / 60), 3) * (1 - q)
                tile(c, x, y, "pass" if p > 0.5 else "new", abs(math.cos(math.pi * p)), s)
        line(c, "Now it’s done.", 568, f, DONE + 8, END - 2, 82)
    if f < END:
        return
    c.translate(0, -70)
    p = out(ph(f, END + 4, END + 20))
    size = 230
    w = width("Landmines", "Inter-800", size)
    bs, gap = 176, 44
    x = 960 - (bs + gap + w) / 2
    a = min(1, p * 1.4)
    c.save()
    c.translate(960, 480)
    c.scale(lerp(0.94, 1, p), lerp(0.94, 1, p))
    c.translate(-960, -480)
    rrect(c, x, 480 - bs / 2, bs, bs, 24, paint(TILE, a))
    rrect(c, x + 1.5, 481.5 - bs / 2, bs - 3, bs - 3, 23, paint(EDGE, a, stroke=3))
    text(c, "Landmines", x + bs + gap, 480 + 82, "Inter-800", size, INK, a, 0, 9 * (1 - p))
    c.restore()
    hit = END + 24
    if f >= hit - 7:
        q = ph(f, hit - 7, hit)
        e = f - hit
        lean = 12 * math.exp(-max(0, e) / 8) * math.sin(e * 0.7) if 0 < e < 60 else 0
        flag(c, x + bs * 0.39, 480 + bs * 0.31, bs * 0.62, ph(q, 0, 0.4), 220 * (1 - q * q), lean)
    u = out(ph(f, END + 34, END + 46))
    s = "npm install -D biome-plugin-landmines"
    dy = 16 * (1 - u)
    ww = width(s, "JBM-500", 46)
    rrect(c, 960 - ww / 2 - 40, 668 + dy, ww + 80, 100, 16, paint(TILE, u))
    text(c, s, 960, 734 + dy, "JBM-500", 46, INK, u, 0.5)
    text(c, "github.com/uinstinct/landmines", 960, 850, "Inter-500", 40, SOFT, out(ph(f, END + 44, END + 56)), 0.5)


# --- output -----------------------------------------------------------------
_surface = None


def scene(f, shot):
    """f may be fractional inside the shutter. shot is the integer frame, so cuts never blend."""
    global _surface
    if _surface is None:
        _surface = skia.Surface(W, H)
    c = _surface.getCanvas()
    c.resetMatrix()
    c.clear(col(BG))
    if shot < BOOM:
        opening(c, f)
    elif shot < CODE - 8:
        blast(c, f)
    elif shot < CODE:
        blast(c, f)
        k = io(ph(f, CODE - 8, CODE), 2)
        c.drawRect(skia.Rect.MakeWH(W, H), paint(BG, k))
    elif shot < BOARD - 8:
        findings(c, f)
    elif shot < FIX:
        rules(c, f)
    elif shot < DONE - 4:
        fixing(c, f)
    else:
        if shot < DONE + 2:
            fixing(c, f)
        finale(c, f)
    return _surface.makeImageSnapshot().toarray(colorType=skia.kRGBA_8888_ColorType)[:, :, :3]


FAST = [(0, 34), (84, 110), (184, 216), (288, 330), (472, 496), (616, 640), (712, 736), (808, 832), (904, 928), (544, 556), (664, 676), (760, 772), (856, 868), (930, 988), (1048, 1150), (1234, 1262), (1284, 1396), (1430, 1475), (1528, 1572)]


ZOOMS = [(88, 110), (186, 214), (1048, 1084)]


def frame(i):
    n = 16 if any(a <= i < b for a, b in ZOOMS) else 6 if any(a <= i < b for a, b in FAST) else 1
    if n == 1:
        return scene(i, i)
    acc = np.zeros((H, W, 3), "f4")
    first = i in (0, BOOM, CODE, BOARD - 8, FIX)
    for j in range(n):
        acc += scene(i + 0.45 * ((j + 0.5) / n - (0 if first else 0.5)), i)
    return np.rint(acc / n).astype("u1")


def _bytes(i):
    return frame(i).tobytes()


def render(path, a=0, b=TOTAL):
    vf = "scale=in_range=full:out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709"
    tags = "-color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709".split()
    p = sp.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-an", "-vf", vf, *tags, "-c:v", "libx264", "-threads", "2", "-preset", "medium", "-crf", "17", "-movflags", "+faststart", str(path)], stdin=sp.PIPE)
    with Pool(4) as pool:
        for data in pool.imap(_bytes, range(a, b), 4):
            p.stdin.write(data)
    p.stdin.close()
    assert p.wait() == 0


def stills(path, frames, cols=4, w=640):
    h = w * 9 // 16
    s = skia.Surface(cols * w, -(-len(frames) // cols) * h)
    c = s.getCanvas()
    for n, i in enumerate(frames):
        im = skia.Image.fromarray(np.dstack([frame(i), np.full((H, W, 1), 255, "u1")]), skia.kRGBA_8888_ColorType)
        c.drawImageRect(im, skia.Rect.MakeXYWH(n % cols * w, n // cols * h, w - 2, h - 2), skia.SamplingOptions(skia.FilterMode.kLinear, skia.MipmapMode.kLinear))
    s.makeImageSnapshot().save(str(path), skia.kPNG)


if __name__ == "__main__":
    if sys.argv[1] == "stills":
        stills(sys.argv[2], [int(x) for x in sys.argv[3:]])
    else:
        render(sys.argv[2], *map(int, sys.argv[3:]))
