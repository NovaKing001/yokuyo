# 抑揚 Yokuyo

Practise Japanese pronunciation by matching the pitch of real speech, karaoke style.

Bring in a video or audio file from YouTube or your own folders, pick a line, say it, and see your
pitch drawn over the original. Each take is graded on melody, rhythm and sound.

## Download

For 64-bit Linux on Intel or AMD:

1. Get the newest `.AppImage` file from [Releases](https://github.com/NovaKing001/yokuyo/releases/latest). No account is needed.
2. Make it executable: in your file manager's Properties, or with `chmod +x Yokuyo-*.AppImage`.
3. Double-click it, or run it in a terminal: `./Yokuyo-1.6.0-linux-x86_64.AppImage`

If it stops with an error about FUSE, add `--appimage-extract-and-run` to the end of that command.
There is no ready-made Windows or Mac version yet.

## Run it from source

    npm install
    npm run build
    npm start

`npm run dev` reloads as you edit. `npm run dist` makes an AppImage and a tar.gz in `dist/`.
`npm run whisper` builds whisper.cpp for the app first (needs git, cmake and a C++ compiler); without it
everything but Whisper works.
`npm run voice` builds the small program behind **Say anything** (needs a C compiler).
Needs Node 22 or newer. ffmpeg comes with the app; yt-dlp is downloaded on the first YouTube download.

## Two ways to practise

- **Listen, then repeat**: the line plays, then you say it on your own.
- **Speak along**: you talk over the original while lines roll by, and each one is graded. Use headphones,
  or the microphone will hear the original too. Each kana lights up as you say it: gold when you follow the
  melody, pink with an arrow when you are too high or too low, with a running melody score and a streak.

Pick words to work on just that part of a line: click a word to hear it, Shift+click or drag for more, then
press R. **By word** (G) shows one dot per kana for the original and for you, for one take or the middle of all.

**Metronome** (T, or the eye menu): a soft tick on each kana as the original speaker says it, or a steady beat at
the pace of the line. The beat is also shown under the melody, so it works with the ticks turned off.

After a take, **Corrected** (C) plays your own voice with the original's pitch: same words, same timing, only the
melody changed. To hear it after your real take every time, turn on **Correct my pitch too** in Settings or under
the eye button. **Then and now** plays your first take of a line and then this one.

## Emulate a voice

Normally only the shape of the melody counts, whatever the height of your voice. To copy a particular speaker, a
"language parent", press V or turn on **Emulate this voice** under the person button in the top bar. Then the height,
range and pace of your voice are compared with theirs too, your curve is drawn at its real height, and the grade counts
all of it: a voice that is far off costs up to 40%. **Corrected** then plays your voice at the height to aim for.
If their voice is more than seven semitones from yours, you aim whole octaves below or above them instead; choose
**Always their real height** to turn that off. Tone of voice, such as breathy or nasal, is not judged.

**Speakers** follows someone across several videos: give them a name, add the recordings they speak in, and see their
voice next to yours, how close your latest lines came, and whether that is getting better. Recordings where mostly they
speak work best. Each speaker has an emulate switch of their own. The daily review and song mode work as before: the
review never emulates, and song mode rests while you emulate a voice.

## Review

The words you scored lowest on come back as cards, at most five new ones a day. You hear the word in its own line and say
it. A word that goes well (80 or more) comes back after 1, 3, 7, 16 and 35 days and then counts as learned; under 65
it starts over. Only the first try of a day counts.

## Habits

The Progress page names patterns in your takes of the last seven days, such as peaking one kana late, starting high
where the original rises, or cutting long vowels short, and compares them with earlier weeks. It only speaks up from
8 chances on, and says "better" or "more often" only when luck is an unlikely explanation. Takes from before 1.5 don't
hold enough detail and are left out.

## Lessons

Short rounds that train your ear: listen, and pick the melody you heard. Four lessons use real recordings.
Two use a synthetic voice, and say so: words with が after them, and extra word pairs. The curve under each
answer is measured from the recording itself.

The four pitch patterns have the same colours everywhere: 平板 heiban is blue, 頭高 atamadaka orange,
中高 nakadaka purple and 尾高 odaka green. The colours can be changed with Custom CSS.

**Long or short?** has pairs such as おばさん and おばあさん, 取る and 通る, 音 and 夫. Pick the word you hear, or say both and see
how long your beats are. The app judges length only, by comparing you with recordings of both words, and says "in
between" when it isn't sure. On real recordings of other speakers it was sure about two times in three, and then right
about 19 times in 20. It has not been measured on learners.

## Say anything

Type a sentence, and a synthetic voice (VOICEVOX Nemo, downloaded once, 109 MB) says it on your own computer.
You see the accents it will use and can move them, then practise the sentence like any other line.
The voice can guess an accent or a reading wrong. Linux on Intel or AMD only.

## Whisper

Optional: download a model in Settings, and Whisper listens to Japanese on your own computer. It can

- write subtitles for a recording that has none. Press E on a line to correct it.
- time each word of subtitles that come without word times.
- show what it heard in your takes, next to the score. It never changes the score: Whisper guesses the word
  you meant, so it can't judge pronunciation, and it can be wrong.

## How the grade works

- **Melody (55%)** compares the shape of your pitch with the original, each relative to the speaker's own
  middle note. A deep voice can match a high one. The live marks in Speak along work the same way; the full grade
  looks at the whole recording, so it can be a little kinder or stricter than they were.
- **Rhythm (25%)** compares how long each kana lasts.
- **Sound (20%)** is a rough comparison of the audio itself. It can't tell you which vowel was wrong.

Strictness is in Settings. Song mode compares actual notes, for singing.
Loud music or people talking over each other make the original's pitch curve less reliable.

## Shortcuts

Space play, R record, ←/→ previous/next line, A original, S yours, C yours corrected, D both, L loop, [ ] speed, F focus, G by word, M mute, T metronome, V emulate, ↑/↓ volume, ? all of them.

## Where things are

| Folder | What it does |
|---|---|
| `src/main`, `src/preload` | Files, library, yt-dlp, ffmpeg, subtitles, Anki |
| `src/main/whisper` | Model downloads, running whisper.cpp, lines and word times |
| `src/main/voice`, `native/voice.c` | Download of the synthetic voice, and talking to VOICEVOX |
| `public/lessons` | Sounds and data of the listening lessons, with their licences |
| `src/engine` | Pitch tracking, Japanese text, scoring |
| `src/renderer` | Interface. Colours are in `styles/tokens.css` |
| `src/shared/types.ts` | The contract between the three |

Your library is in `~/.config/Yokuyo`. Local files are played from where they are and never changed.

## Credits

SwiftF0 pitch model (MIT), kuromoji and IPADIC, pitch accents from Kanjium (CC BY-SA 4.0),
Zen Maru Gothic (OFL), yt-dlp, ffmpeg (GPL),
whisper.cpp and Silero VAD (MIT).
Lessons: recordings from Kanji alive (CC BY 4.0) and WaniKani by Tofugu (CC BY-SA 4.0), and VOICEVOX Nemo.
Synthetic voice: VOICEVOX Nemo with VOICEVOX CORE (MIT), VOICEVOX ONNX Runtime (its own terms, stored with the
download) and the Open JTalk dictionary (BSD). The starter lesson is a synthetic voice made with Open JTalk.
Only download videos you have the right to use.
