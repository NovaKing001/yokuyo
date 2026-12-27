"""Regenerates the starter lesson and test fixtures (needs: pip install pyopenjtalk-plus soundfile scipy)."""
import json, pathlib, numpy as np, soundfile as sf, pyopenjtalk
from scipy.signal import resample_poly
root = pathlib.Path(__file__).resolve().parent.parent
LINES = [("おはようございます。","Good morning."),("今日はいい天気ですね。","Nice weather today, isn't it?"),
 ("すみません、駅はどこですか。","Excuse me, where is the station?"),("雨が降っているから、傘を持っていきます。","It's raining, so I'm taking an umbrella."),
 ("箸で食べますか、それともフォークがいいですか。","Will you eat with chopsticks, or would a fork be better?"),("橋の端を歩かないでください。","Please don't walk along the edge of the bridge."),
 ("日本語の発音は、思ったより難しいです。","Japanese pronunciation is harder than I expected."),("ゆっくり話してもらえますか。","Could you speak slowly, please?")]
def say(t, half=0.0, speed=1.0):
    x, sr = pyopenjtalk.tts(t, speed=speed, half_tone=half)
    x = resample_poly(x/32768, 1, 3) * .8
    lab = pyopenjtalk.make_label(pyopenjtalk.run_frontend(t))
    return x.astype(np.float32), 16000, lab
out, cues, t = [np.zeros(12800,np.float32)], [], .8
for i,(ja,en) in enumerate(LINES):
    x,sr,_ = say(ja, speed=.92)
    a = np.flatnonzero(np.abs(x)>.01); x = x[max(0,a[0]-800):a[-1]+1600]
    cues.append(dict(start=round(t,3), end=round(t+len(x)/sr,3), ja=ja, en=en)); out += [x, np.zeros(16000,np.float32)]; t += len(x)/sr+1
d = root/'public/sample'; d.mkdir(parents=True, exist_ok=True)
sf.write(d/'first-lines.wav', np.concatenate(out), 16000, subtype='PCM_16')
json.dump(cues, open(d/'first-lines.json','w'), ensure_ascii=False, indent=1)
fx = root/'tests/fixtures'; fx.mkdir(parents=True, exist_ok=True)
base = "雨が降っているから、傘を持っていきます。"
for name,kw in dict(ref={}, higher_voice=dict(half=7), lower_voice=dict(half=-6), slower=dict(speed=.8), faster=dict(speed=1.2)).items():
    x,sr,_ = say(base, **kw); sf.write(fx/f'ame_{name}.wav', x, sr, subtype='PCM_16')
x,sr,_ = say("今日はとても暑いので、水をたくさん飲みました。"); sf.write(fx/'other_sentence.wav', x, sr, subtype='PCM_16')
import pyworld
r,sr = sf.read(fx/'ame_ref.wav'); f,tt = pyworld.harvest(r,sr); sp = pyworld.cheaptrick(r,f,tt,sr); ap = pyworld.d4c(r,f,tt,sr)
v=f>0; m=np.exp(np.log(f[v]).mean())
flat=np.where(v,m,0); inv=np.where(v,m*m/np.maximum(f,1),0)
for n,ff in (('flat',flat),('inverted',inv)):
    y=pyworld.synthesize(ff.astype(float),sp,ap,sr); sf.write(fx/f'ame_{n}.wav', (y/np.abs(y).max()*.7).astype(np.float32), sr, subtype='PCM_16')
rng=np.random.default_rng(0); n=len(r); T=np.arange(n)/sr
chord=sum(np.sign(np.sin(2*np.pi*f0*T))*.25+np.sin(2*np.pi*f0*T) for f0 in (130.8,164.8,196.0))
chord=chord/np.sqrt((chord**2).mean())*np.sqrt((r**2).mean())*10**(-10/20)
sf.write(fx/'ame_ref_with_music.wav', (r+chord+rng.normal(0,.002,n)).clip(-1,1).astype(np.float32), sr, subtype='PCM_16')
sf.write(fx/'silence.wav', rng.normal(0,.0008,sr*3).astype(np.float32), sr, subtype='PCM_16')
