"""Draws chess diagrams the way books print and scan them, to teach a small network what pieces look like."""
import glob, os

import numpy as np
from PIL import Image
from scipy import ndimage as nd

CLASSES = '.PNBRQKpnbrqk'
TILE = 24

def load(folder):
    """Piece sets, each a folder with K.png for White and k_.png for Black, and so on, with a clear background."""
    sets = []
    for d in sorted(glob.glob(f'{folder}/*')):
        s = {}
        for c in 'PNBRQK':
            for k, f in ((c, f'{d}/{c}.png'), (c.lower(), f'{d}/{c.lower()}_.png')):
                a = np.asarray(Image.open(f).convert('RGBA'), np.float32) / 255
                rgb = a[..., :3] @ np.array([.299, .587, .114], np.float32)
                s[k] = (rgb, a[..., 3])
        sets.append((os.path.basename(d), s))
    return sets

def paper_piece(rgb, alpha, rng, white):
    """A set made for screens, as a book prints it: black ink on paper."""
    ys, xs = np.where(alpha > .3)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    rgb, alpha = rgb[y0:y1, x0:x1], alpha[y0:y1, x0:x1]
    solid = nd.binary_erosion(alpha > .6, iterations=5); solid = solid if solid.sum() > 60 else alpha > .5
    body = np.median(rgb[solid])
    if white: rgb = np.clip(rgb / max(body, .3), 0, 1)  # paper inside, ink around it
    else:  # ink inside, with thin lines of paper
        hi = np.percentile(rgb[alpha > .5], 99); rgb = np.clip((rgb - body) / max(hi - body, .3), 0, 1)
        if rng.random() < .2: rgb = rgb * rng.uniform(0, .6)
    if rng.random() < .75:  # flat ink, as fonts have, in place of a screen's shading
        k = rng.uniform(6, 16); t = rng.uniform(.4, .65); rgb = 1 / (1 + np.exp(-k * (rgb - t)))
    return rgb, alpha

def dark_square(rng, n):
    """How a book shades a dark square: grey, lines, dots or a mix of them."""
    kind = rng.choice(['grey', 'line', 'cross', 'dot', 'noise'], p=[.36, .42, .06, .1, .06])
    y, x = np.mgrid[0:n * 8, 0:n * 8].astype(np.float32)
    if kind == 'grey': return np.full((n * 8, n * 8), rng.uniform(.3, .88), np.float32)
    period = rng.uniform(.045, .2) * n
    if kind in ('line', 'cross'):
        a = rng.choice([45, 135, 0, 90, rng.uniform(0, 180)], p=[.55, .22, .08, .05, .1]) * np.pi / 180
        w = rng.uniform(.18, .55)
        def lines(a): return ((x * np.sin(a) + y * np.cos(a)) % period) / period
        ink = lines(a) < w
        if kind == 'cross': ink |= lines(a + np.pi / 2) < w
        base = 1 - ink * rng.uniform(.6, 1)
        return (base * (rng.uniform(.75, 1) if rng.random() < .25 else 1)).astype(np.float32)
    if kind == 'dot':
        u, v = (x + y) / 1.414, (x - y) / 1.414
        d = np.hypot((u % period) - period / 2, (v % period) - period / 2)
        return (1 - (d < period * rng.uniform(.22, .46)) * rng.uniform(.6, 1)).astype(np.float32)
    return np.clip(nd.gaussian_filter(rng.standard_normal((n * 8, n * 8)), rng.uniform(.4, 1.3)) * rng.uniform(.3, .9) + rng.uniform(.5, .8), 0, 1).astype(np.float32)

def random_position(rng):
    """Any piece on any square, for learning shapes and not chess."""
    b = np.zeros((8, 8), np.int64)
    fill = rng.uniform(.3, .75)
    p = np.array([0] + [1.05, 1.05, 1.05, 1.05, 1.15, 1.25] * 2); p /= p.sum()
    for r in range(8):
        for f in range(8):
            if rng.random() < fill: b[r, f] = rng.choice(13, p=p)
    return b

def draw(sets, rng, pos=None, style=None):
    name, s = sets[rng.integers(len(sets))] if style is None else style
    n = 56
    pos = random_position(rng) if pos is None else pos
    light = np.full((n * 8, n * 8), rng.uniform(.86, 1) if rng.random() < .3 else 1, np.float32)
    dark = dark_square(rng, n)
    yy, xx = np.mgrid[0:8 * n, 0:8 * n] // n
    img = np.where((yy + xx) % 2 == 1, dark, light)
    if rng.random() < .3:  # lines between the squares
        w = rng.integers(1, 3)
        for k in range(9):
            a = max(0, k * n - w // 2); img[a:a + w] *= .2; img[:, a:a + w] *= .2
    size, wide = rng.uniform(.66, .98), rng.uniform(.88, 1.12)
    halo = rng.random() < .35; pawns = rng.uniform(.82, 1); base = rng.random() < .5
    lift = rng.uniform(-.05, .05); cache = {}
    ref = max(max(np.ptp(np.where(s[c][1] > .3)[0]), np.ptp(np.where(s[c][1] > .3)[1])) for c in 'KQRBN')
    brick = {'R'} if rng.random() < .16 else set('KQRBN') if rng.random() < .05 else set()
    grey = rng.uniform(.12, .5) if rng.random() < .3 else 0  # black pieces filled with grey, with a black edge or none
    edge = rng.integers(0, 5); tint = rng.uniform(.68, .95) if rng.random() < .2 else 1  # and white ones a little dark
    see = rng.random() < .1  # ink alone, with the square showing through a white piece
    for r in range(8):
        for f in range(8):
            c = CLASSES[pos[r, f]]
            if c == '.': continue
            if c not in cache:
                rgb, al = paper_piece(*s[c], rng, c.isupper())
                h = max(6, int(rgb.shape[0] / ref * size * n * (pawns if c in 'Pp' else 1))); w = max(6, int(rgb.shape[1] / ref * size * n * wide * (pawns if c in 'Pp' else 1)))
                h, w = min(h, n + 4), min(w, n + 4)
                if rng.random() < .5:
                    H, W = rgb.shape; k = rng.uniform(.0, .05) * H; U = [nd.gaussian_filter(rng.standard_normal((H, W)), H / 6) for _ in (0, 1)]; U = [u / (np.abs(u).max() + 1e-6) * k for u in U]
                    yy2, xx2 = np.mgrid[0:H, 0:W]; at = [yy2 + U[0], xx2 + U[1]]; rgb = nd.map_coordinates(rgb, at, order=1, mode='nearest'); al = nd.map_coordinates(al, at, order=1, mode='constant')
                g = np.asarray(Image.fromarray(rgb.astype(np.float32)).resize((w, h), Image.LANCZOS)); a = np.asarray(Image.fromarray(al.astype(np.float32)).resize((w, h), Image.LANCZOS))
                if c.isupper() and (c in brick or rng.random() < .03):
                    H, W = g.shape; yy3, xx3 = np.mgrid[0:H, 0:W]; k = rng.uniform(.09, .2) * n; lines = (yy3 % k) < max(1, k * rng.uniform(.12, .3))
                    if rng.random() < .7: lines |= ((xx3 + (yy3 // k) * k * .9) % (k * 1.8)) < max(1, k * rng.uniform(.12, .3))
                    if rng.random() < .3: lines = ((xx3 + yy3) % k) < k * rng.uniform(.2, .5)
                    g = np.where(lines & (a > .5), g * rng.uniform(0, .5), g)
                if grey and c.islower(): g = np.where(nd.binary_erosion(a > .5, iterations=int(edge)) if edge else a > .5, np.maximum(g, grey), g)
                if tint < 1 and c.isupper(): g = np.where(a > .5, np.minimum(g, tint), g)
                cache[c] = np.clip(g, 0, 1), np.clip(a, 0, 1)
            g, a = cache[c]; h, w = g.shape
            y = int(r * n + (n - h) / 2 + (((n - h) / 2 - 2) if base else 0) + lift * n + rng.normal(0, .5)); x = int(f * n + (n - w) / 2 + rng.normal(0, .5))
            y0, x0 = max(0, y), max(0, x); y1, x1 = min(8 * n, y + h), min(8 * n, x + w)
            g2, a2 = g[y0 - y:y1 - y, x0 - x:x1 - x], a[y0 - y:y1 - y, x0 - x:x1 - x]
            v = img[y0:y1, x0:x1]
            if halo:
                m = nd.binary_dilation(a2 > .4, iterations=2); v[m] = 1
            if see and c.isupper(): v[:] = np.minimum(v, 1 - a2 * (1 - g2))
            else: v[:] = v * (1 - a2) + g2 * a2
    m = 44  # what is around a diagram: its frame, coordinates, and paper
    page = np.ones((8 * n + 2 * m, 8 * n + 2 * m), np.float32)
    page[m:-m, m:-m] = img
    fr = rng.choice([0, 1, 2, 3], p=[.15, .45, .2, .2]); gap = rng.integers(0, 7) if fr > 1 else 0; w = rng.integers(1, 7)
    if fr:
        a, b = m - gap - w, 8 * n + m + gap + w
        page[a:a + w, a:b] = page[b - w:b, a:b] = 0; page[a:b, a:a + w] = page[a:b, b - w:b] = 0
        if fr == 3: page[m - 1:m, m:-m] = page[-m:-m + 1, m:-m] = 0; page[m:-m, m - 1:m] = page[m:-m, -m:-m + 1] = 0
    return page, m, n, pos, name

def scan(page, rng):
    """Printing and scanning: ink that spreads or thins, blur, noise, uneven light and poor contrast."""
    r = rng.random()
    if r < .18: page = nd.grey_erosion(page, size=(2, 2) if rng.random() < .6 else (3, 3))
    elif r < .32: page = nd.grey_dilation(page, size=(2, 2))
    if rng.random() < .3: page = nd.gaussian_filter(page, rng.uniform(.6, 2.2))
    if rng.random() < .15:  # worn type: ink missing in spots
        hole = nd.gaussian_filter(rng.standard_normal(page.shape), rng.uniform(1, 2.5)); page = np.where(hole > np.quantile(hole, rng.uniform(.93, .99)), 1, page)
    if rng.random() < .3:  # specks of dirt
        for _ in range(rng.integers(1, 14)):
            y, x = rng.integers(8, page.shape[0] - 8), rng.integers(8, page.shape[1] - 8); h, w = rng.integers(1, 7), rng.integers(1, 7); page[y - h:y + h, x - w:x + w] *= np.where(rng.random((2 * h, 2 * w)) < .75, rng.uniform(0, .6), 1)
    if rng.random() < .12: page = (page > rng.uniform(.35, .65)).astype(np.float32)
    lo = rng.uniform(0, .3) if rng.random() < .5 else 0; hi = rng.uniform(.72, 1) if rng.random() < .5 else 1
    page = lo + page * (hi - lo)
    if rng.random() < .4: page = page + rng.normal(0, rng.uniform(.01, .09), page.shape)
    if rng.random() < .15: page = page * np.linspace(1, rng.uniform(.75, .97), page.shape[1])[None, :]
    return page.astype(np.float32)

def cut(page, m, n, rng, jitter=1.0):
    """The 64 squares as the app cuts them, a little off, turned and stretched as a real scan leaves them."""
    ang = rng.normal(0, .9) * np.pi / 180 * jitter; sx, sy = 1 + rng.normal(0, .008, 2) * jitter
    ox, oy = rng.normal(0, .03, 2) * n * jitter; c = m + 4 * n
    k = 2; t = TILE * k  # sampled finely, then averaged, like the app's own area average
    g = (np.arange(8 * t) + .5) / t * n - 4 * n
    X, Y = np.meshgrid(g * sx, g * sy); co, si = np.cos(ang), np.sin(ang)
    px = c + ox + X * co - Y * si; py = c + oy + X * si + Y * co
    # A diagram small on the page has few pixels to a square.
    s = rng.uniform(.3, 1) if rng.random() < .55 else 1
    if s < 1:
        h = int(page.shape[0] * s); page = np.asarray(Image.fromarray(page).resize((h, h), Image.BOX if rng.random() < .5 else Image.BILINEAR)); px, py = px * s, py * s
    v = nd.map_coordinates(page, [py - .5, px - .5], order=1, mode='nearest')
    v = v.reshape(8 * TILE, k, 8 * TILE, k).mean((1, 3))
    return v.reshape(8, TILE, 8, TILE).transpose(0, 2, 1, 3)

def normalise(tiles):
    """Paper white and ink black, judged by the whole board."""
    hi = np.percentile(tiles, 97); lo = np.percentile(tiles, 1.5)
    return np.clip((tiles - lo) / max(hi - lo, .15), 0, 1)

def batch(args):
    folder, seed, count = args
    rng = np.random.default_rng(seed); sets = load(folder); X, Y, S = [], [], []
    for _ in range(count):
        page, m, n, pos, name = draw(sets, rng)
        t = normalise(cut(scan(page, rng), m, n, rng)).reshape(64, TILE, TILE); y = pos.reshape(64)
        keep = (y > 0) | (rng.random(64) < .45)
        X.append((t[keep] * 255).astype(np.uint8)); Y.append(y[keep]); S.append(np.full(keep.sum(), [i for i, q in enumerate(sets) if q[0] == name][0]))
    return np.concatenate(X), np.concatenate(Y), np.concatenate(S)
