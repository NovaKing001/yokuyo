"""Trains src/engine/core/phone-model.json, the small phone classifier behind alignment and the sound score.

  python3 scripts/train-aligner.py VOICES_DIR ACCENTS_TXT [utterances=700]

VOICES_DIR holds HTS voices (*.htsvoice); the shipped model used Mei (five styles, MMDAgent, CC BY 3.0) and
NIT ATR503 M001 (Nagoya Institute of Technology, CC BY 3.0). ACCENTS_TXT is the kanjium list, used as a word list.
Needs: pyopenjtalk-plus numpy scipy swift-f0. Takes about ten minutes on two cores.
Phone durations are exact because HTS state durations depend on the label alone.
"""
import base64, json, pathlib, random, re, sys
import numpy as np, pyopenjtalk as P, swift_f0
from pyopenjtalk.htsengine import HTSEngine
from scipy.signal import lfilter, resample_poly

SR, HOP, NFFT, WIN, NMEL, NCEP = 16000, 128, 512, 400, 26, 12
CTX = [-8, -5, -3, -1, 0, 1, 3, 5, 8]
SCALE = np.array([4.0, 3.2, 2.6, 2.4, 2.0, 1.8, 1.6, 1.5, 1.4, 1.3, 1.2, 1.1])
CL = "sil cl a i u e o dv N k g s sh z j t ch ts d n h hy f b p m y r w".split()
MAP = {**{c: c for c in CL}, "pau": "sil", "xx": "sil", "A": "dv", "I": "dv", "U": "dv", "E": "dv", "O": "dv", "ky": "k", "kw": "k", "gy": "g", "gw": "g",
       "ty": "t", "dy": "d", "ny": "n", "by": "b", "py": "p", "my": "m", "ry": "r", "v": "b", "vy": "b", "fy": "f"}

# ── features, the same as src/engine/core/dsp.ts and phones.ts ──
win = .54 - .46 * np.cos(2 * np.pi * np.arange(WIN) / (WIN - 1))
mel, unmel = (lambda f: 1127 * np.log(1 + f / 700)), (lambda m: 700 * (np.exp(m / 1127) - 1))
edge = unmel(np.linspace(mel(80), mel(7600), NMEL + 2)) * NFFT / SR
B = np.zeros((NMEL, NFFT // 2 + 1))
for b in range(NMEL):
    l, c, r = edge[b:b + 3]
    for k in range(int(np.ceil(l)), int(np.floor(r)) + 1): B[b, k] = max(0, min((k - l) / (c - l), (r - k) / (r - c)))
D = np.sqrt(2 / NMEL) * np.cos(np.pi * (np.arange(NCEP)[:, None] + 1) * (np.arange(NMEL) + .5) / NMEL)
det = swift_f0.SwiftF0()

def inputs(x):
    n = max(1, len(x) // HOP); p = np.concatenate([np.zeros(WIN // 2 + 1), x, np.zeros(WIN)]).astype(np.float64)
    idx = np.arange(n)[:, None] * HOP + np.arange(WIN) + 1
    db = np.maximum(-90, 10 * np.log10((p[idx] ** 2).sum(1) / WIN + 1e-12))
    cep = np.log(np.abs(np.fft.rfft((p[idx] - .97 * p[idx - 1]) * win, NFFT)) ** 2 @ B.T + 1e-7) @ D.T
    conf = det.detect(x.astype(np.float32), SR, 60, 1100).confidence
    voiced, top = np.interp(np.arange(n) / 2, np.arange(len(conf)), conf), np.quantile(db, .95)
    cep = (cep - cep[db > top - 30].mean(0)) / SCALE
    base = np.concatenate([cep, (np.clip(db - top, -50, 10) / 12 + 1.5)[:, None], (voiced * 2 - 1)[:, None]], 1)
    return np.concatenate([base[np.clip(np.arange(n) + o, 0, n - 1)] for o in CTX], 1).astype(np.float32)

def labels(ph, d, n, warp):
    return np.array([CL.index(MAP[p]) for p in ph])[np.minimum(np.searchsorted(np.cumsum(d) * warp, np.arange(n) * HOP / SR, side="right"), len(ph) - 1)]

# ── speech with known timing ──
engines = {}
def say(text, voice, half):
    e = engines.setdefault(voice, HTSEngine(str(voice).encode())); fs = e.get_sampling_frequency()
    lab = P.make_label(P.run_frontend(text)); d = [len(e.synthesize([l])) / fs for l in lab]
    e.add_half_tone(half); x = e.synthesize(lab); e.add_half_tone(0)
    return resample_poly(x / 32768, 1, fs // SR), [l.split("-")[1].split("+")[0] for l in lab], d

rng = np.random.default_rng(3)
def music(n):
    y, beat, root = np.zeros(n), rng.uniform(.35, .8), rng.uniform(80, 220)
    for i in range(int(n / SR / beat) + 1):
        s = int(i * beat * SR)
        if s >= n: break
        m = min(n - s, int(beat * SR * rng.uniform(.8, 1.3))); t = np.arange(m) / SR; r = root * 2 ** (rng.choice([0, 3, 5, 7, -2]) / 12)
        for iv in rng.choice([0, 3, 4, 7, 10, 12, 16, 19, 24], rng.integers(2, 5), replace=False):
            f = r * 2 ** (iv / 12)
            y[s:s + m] += np.exp(-t * rng.uniform(.3, 5)) * sum(np.sin(2 * np.pi * f * h * t + rng.uniform(0, 6)) / h ** rng.uniform(.8, 1.8) for h in range(1, 6) if f * h < 7500)
        if rng.random() < .6: k = min(m, 2000); y[s:s + k] += rng.normal(0, 1, k) * np.exp(-np.arange(k) / rng.uniform(100, 500)) * rng.uniform(.5, 2.5)
    return y

def vary(x, first):
    """another voice (resampling moves pitch and formants), room, microphone and background"""
    w = 1.
    if not first or rng.random() < .5: num = int(round(rng.uniform(.8, 1.28) * 100)); w = num / 100; x = resample_poly(x, num, 100)
    if rng.random() < .6: x = lfilter([1, rng.uniform(-.5, .5)], [1, rng.uniform(-.3, .3)], x)
    if rng.random() < .3:
        n = int(rng.uniform(.05, .25) * SR); h = rng.normal(0, 1, n) * np.exp(-np.arange(n) / (n / 4)) * rng.uniform(.02, .12); h[0] = 1; x = np.convolve(x, h)[:len(x)]
    level = np.sqrt(np.mean(x[np.abs(x) > np.abs(x).max() * .05] ** 2))
    if rng.random() < .65:
        z = music(len(x)) if rng.random() < .65 else lfilter([1], [1, -rng.uniform(0, .95)], rng.normal(0, 1, len(x)))
        x = x + z * level / np.sqrt((z ** 2).mean() + 1e-12) * 10 ** (-rng.uniform(3, 28) / 20)
    x = x + rng.normal(0, 10 ** (rng.uniform(-80, -55) / 20), len(x))
    return (x / np.abs(x).max() * rng.uniform(.1, .9)).astype(np.float32), w

def train(X, Y, dims, epochs):
    r = np.random.default_rng(0); L = len(dims) - 1; bs = 1024
    P_ = [r.normal(0, 1 / np.sqrt(a), (a, b)).astype(np.float32) for a, b in zip(dims, dims[1:])] + [np.zeros(d, np.float32) for d in dims[1:]]
    m, v = [np.zeros_like(p) for p in P_], [np.zeros_like(p) for p in P_]; k, total = 0, epochs * (len(X) // bs)
    for e in range(epochs):
        order, hit = r.permutation(len(X)), 0
        for s in range(0, len(X) - bs, bs):
            i = order[s:s + bs]; h = [X[i]]
            for l in range(L): z = h[-1] @ P_[l] + P_[L + l]; h.append(np.maximum(z, 0) if l < L - 1 else z)
            q = np.exp(z - z.max(1, keepdims=True)); q /= q.sum(1, keepdims=True); hit += (q.argmax(1) == Y[i]).mean()
            q[np.arange(bs), Y[i]] -= 1; g = q / bs; G = [None] * len(P_)
            for l in range(L - 1, -1, -1):
                G[l], G[L + l] = h[l].T @ g + 1e-6 * P_[l], g.sum(0)
                if l: g = (g @ P_[l].T) * (h[l] > 0)
            k += 1; lr = 1e-3 * (1 + np.cos(np.pi * min(1, k / total))) + 1e-5
            for j in range(len(P_)):
                m[j] = .9 * m[j] + .1 * G[j]; v[j] = .999 * v[j] + .001 * G[j] ** 2
                P_[j] -= lr * (m[j] / (1 - .9 ** k)) / (np.sqrt(v[j] / (1 - .999 ** k)) + 1e-8)
        print("epoch", e, "frame accuracy", round(hit / max(1, len(X) // bs), 3), flush=True)
    return P_[:L], P_[L:]

def pack(net):
    out = []
    for W, b in zip(*net):
        a = np.concatenate([W.ravel(), b]); s = float(np.abs(a).max() / 32767)
        out.append(dict(rows=W.shape[0], cols=W.shape[1], scale=float("%.6g" % s), data=base64.b64encode(np.round(a / s).astype("<i2").tobytes()).decode()))
    return out

if __name__ == "__main__":
    voices = sorted(pathlib.Path(sys.argv[1]).rglob("*.htsvoice")); count = int(sys.argv[3]) if len(sys.argv) > 3 else 700
    # as many lines from the male voice as from the female one
    male = [v for v in voices if "nitech" in v.name] or voices; female = [v for v in voices if "nitech" not in v.name] or voices
    pick = random.Random(1)
    words = [l.split("\t") for l in open(sys.argv[2], encoding="utf8").read().split("\n") if l.count("\t") == 2]
    words = [w for w in words if 2 <= len(w[1] or w[0]) <= 7 and re.fullmatch(r"[\u3041-\u30ff\u4e00-\u9fff々ー]+", w[0])]
    lines = []
    for n in range(count):
        s = "".join((w[1] or w[0] if pick.random() < .5 else w[0]) + pick.choice(["が", "は", "を", "に", "で", "と", "の", "も", "から", "、", "。", ""]) for w in pick.sample(words, pick.randint(2, 5)))
        lines.append(say(s, (male if n % 10 < 4 else female)[n // 10 % len(male if n % 10 < 4 else female)], pick.choice([-4, -2, 0, 0, 2, 4])))
    X, Y = [], []
    for turn in range(3):
        for x, ph, d in lines: y, w = vary(x, turn == 0); f = inputs(y); X.append(f); Y.append(labels(ph, d, len(f), w))
    X, Y = np.concatenate(X), np.concatenate(Y); keep = (Y != 0) | (rng.random(len(Y)) < .35); X, Y = X[keep], Y[keep]
    full = train(X, Y, [X.shape[1], 96, 64, len(CL)], 9)
    level = [c * 14 + k for c in range(len(CTX)) for k in (12, 13)]
    lite = train(X[:, level], Y, [len(level), 40, len(CL)], 4)  # level and voicing only, for when no samples are at hand
    lengths = {}
    for _, ph, d in lines:
        n = sum(p in "aiueoAIUEON" or p == "cl" for p in ph); mora = sum(q for p, q in zip(ph, d) if p not in ("sil", "pau")) / n
        for p, q in zip(ph, d): lengths.setdefault(MAP[p], []).append(np.log(q / mora))
    out = pathlib.Path(__file__).resolve().parent.parent / "src/engine/core/phone-model.json"
    json.dump(dict(classes=CL, context=CTX, cepScale=SCALE.tolist(), logPrior=[round(float(np.log(p + 1e-4)), 3) for p in np.bincount(Y, minlength=len(CL)) / len(Y)],
                   duration={k: [round(float(np.mean(v)), 3), round(float(max(.25, np.std(v))), 3)] for k, v in lengths.items()}, full=pack(full), lite=pack(lite)),
              open(out if count >= 100 else "/tmp/phone-model-smoke.json", "w"), separators=(",", ":"))
