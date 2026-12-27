# 抑揚 Yokuyo

Practise Japanese pronunciation by matching the pitch of real speech, karaoke style.

Bring in a video or audio file from YouTube or your own folders, pick a line, say it, and see your
pitch drawn over the original. Each take is graded on melody, rhythm and sound.

## Run it

    npm install
    npm run build
    npm start

`npm run dev` reloads as you edit. `npm run dist` makes an AppImage and a tar.gz in `dist/`.
Needs Node 22 or newer. ffmpeg comes with the app; yt-dlp is downloaded on the first YouTube download.

## Two ways to practise

- **Listen, then repeat**: the line plays, then you say it on your own.
- **Speak along**: you talk over the original while lines roll by, and each one is graded. Use headphones,
  or the microphone will hear the original too.

Pick words to work on just that part of a line: click a word to hear it, Shift+click or drag for more, then
press R. **By word** (G) shows one dot per kana for the original and for you, for one take or the middle of all.

## How the grade works

- **Melody (55%)** compares the shape of your pitch with the original, each relative to the speaker's own
  middle note. A deep voice can match a high one.
- **Rhythm (25%)** compares how long each kana lasts.
- **Sound (20%)** is a rough comparison of the audio itself. It can't tell you which vowel was wrong.

Strictness is in Settings. Song mode compares actual notes, for singing.
Loud music or people talking over each other make the original's pitch curve less reliable.

## Shortcuts

Space play, R record, ←/→ previous/next line, A original, S yours, D both, L loop, [ ] speed, F focus, G by word, M mute, ↑/↓ volume, ? all of them.

## Where things are

| Folder | What it does |
|---|---|
| `src/main`, `src/preload` | Files, library, yt-dlp, ffmpeg, subtitles, Anki |
| `src/engine` | Pitch tracking, Japanese text, scoring |
| `src/renderer` | Interface. Colours are in `styles/tokens.css` |
| `src/shared/types.ts` | The contract between the three |

Your library is in `~/.config/Yokuyo`. Local files are played from where they are and never changed.

## Credits

SwiftF0 pitch model (MIT), kuromoji and IPADIC, pitch accents from Kanjium (CC BY-SA 4.0),
Zen Maru Gothic (OFL), yt-dlp, ffmpeg (GPL). The starter lesson is a synthetic voice made with Open JTalk.
Only download videos you have the right to use.
