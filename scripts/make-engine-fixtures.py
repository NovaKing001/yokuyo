"""Regenerates the learner takes in tests/fixtures/take_*.wav and tests/fixtures/timings.json.

  python3 scripts/make-engine-fixtures.py        (needs: pyopenjtalk-plus pyworld numpy scipy soundfile)

Each take is the reference sentence with one known mistake, spoken by another "person" (lower pitch, longer vocal tract).
"""
import json, pathlib
import numpy as np, pyopenjtalk as P, pyworld as pw, soundfile as sf
from pyopenjtalk.htsengine import HTSEngine
from scipy.signal import resample_poly
SR = 16000; out = pathlib.Path(__file__).resolve().parent.parent / "tests/fixtures"; rng = np.random.default_rng(11)
AME, KYO = "雨が降っているから、傘を持っていきます。", "今日はとても暑いので、水をたくさん飲みました。"

def say(text):
    e = HTSEngine(P.DEFAULT_HTS_VOICE); lab = P.make_label(P.run_frontend(text)); fs = e.get_sampling_frequency()
    d = [len(e.synthesize([l])) / fs for l in lab]
    return resample_poly(e.synthesize(lab) / 32768, 1, fs // SR), [l.split("-")[1].split("+")[0] for l in lab], np.cumsum([0, *d])

def person(x, st=lambda s: s - 5, warp=None, tract=.88):
    """x with its semitone contour passed through st(), 5 ms frames moved by warp (new position of each frame)"""
    f, t = pw.harvest(x, SR, f0_floor=60, f0_ceil=600); s, a = pw.cheaptrick(x, f, t, SR), pw.d4c(x, f, t, SR); n = len(f); v = f > 0
    c = np.interp(np.arange(n), np.arange(n)[v], 12 * np.log2(f[v])); f = np.where(v, 2 ** (st(c) / 12), 0)
    if warp is not None: i = np.clip(np.round(np.interp(np.arange(int(warp[-1])), warp, np.arange(n))).astype(int), 0, n - 1); f, s, a = f[i], s[i], a[i]
    k = np.arange(s.shape[1]); s, a = (np.stack([np.interp(k / tract, k, r) for r in q]) for q in (s, a))
    y = pw.synthesize(f.copy(), s.copy(order="C"), a.copy(order="C"), SR); return y / np.abs(y).max() * .5

def wobble(n, sd, tau):
    k = np.exp(-.5 * (np.arange(-3 * tau, 3 * tau + 1) / tau) ** 2); z = np.convolve(rng.normal(0, 1, n + 6 * tau), k, "valid")[:n]; return z / z.std() * sd

def save(name, x): sf.write(out / f"take_{name}.wav", np.asarray(x, np.float32), SR, subtype="PCM_16")
def frames(x): return len(pw.harvest(x, SR, f0_floor=60, f0_ceil=600)[0])

ame, _, at = say(AME); n = frames(ame)
for sd in (1.25, 3, 5):
    w = np.maximum.accumulate(np.arange(n) + wobble(n, 8, 30)); save(f"ame_wobble{sd}", person(ame, lambda s: s - 5 + wobble(n, sd, 24), w - w[0]))
save("ame_small_range", person(ame, lambda s: np.median(s) - 5 + (s - np.median(s)) * .3))
x = person(ame); save("ame_first_half", x[:int(len(x) * .55)])
save("ame_late_noisy", np.r_[np.zeros(int(1.2 * SR)), x, np.zeros(SR)] + rng.normal(0, np.sqrt((x ** 2).mean()) * 10 ** (-12 / 20), len(x) + int(2.2 * SR)))
save("ame_candy", person(say("飴が降っているから、傘を持っていきます。")[0]))
w = np.interp(np.arange(n), [0, n], [0, n / .75]); save("ame_karaoke75", np.r_[np.zeros(int(.3 * SR)), person(ame, warp=w)])
kyo, ph, at = say(KYO); m = frames(kyo); a, b = at[1] * 200, at[4] * 200  # きょう
cut = (b - a) * .5; save("kyo_short_vowel", person(kyo, warp=np.interp(np.arange(m), [0, at[2] * 200, b, m], [0, at[2] * 200, b - cut, m - cut])))

VOWELS = {*"aiueoAIUEON", "cl"}; T = {}
for name, text in (("ame_ref", AME), ("other_sentence", KYO)):
    _, ph, at = say(text); rows, start = [], None
    for p, s, e in zip(ph, at, at[1:]):
        if p in ("sil", "pau"): start = None; continue
        start = s if start is None else start
        if p in VOWELS: rows.append([round(start, 4), round(e, 4)]); start = None
    T[name] = dict(text=text, morae=rows)
json.dump(T, open(out / "timings.json", "w"), ensure_ascii=False)
