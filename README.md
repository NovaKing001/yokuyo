<p align="center">
  <img src="docs/images/banner.png" alt="Yokuyo: practice Japanese pronunciation, karaoke style" width="100%">
</p>

<p align="center">
  <a href="https://github.com/NovaKing001/yokuyo/releases/latest"><img src="https://img.shields.io/github/v/release/NovaKing001/yokuyo?label=download&color=f78fa7&labelColor=16302f" alt="Newest download"></a>
  <img src="https://img.shields.io/badge/for-Windows_%C2%B7_Mac_%C2%B7_Linux-9ccfb8?labelColor=16302f" alt="For Windows, Mac and Linux">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL_3.0_or_later-f2c14e?labelColor=16302f" alt="License: GPL 3.0 or later"></a>
</p>

<p align="center">
  <b><a href="#download">Download</a></b> ·
  <b><a href="docs/README.md">Guide</a></b> ·
  <b><a href="docs/troubleshooting.md">Something not working?</a></b> ·
  <b><a href="THIRD-PARTY-NOTICES.md">Credits</a></b>
</p>

Bring in a video or audio file, from YouTube or your own folders. Pick a line, say it, and see your pitch drawn over the
original. Your voice
[stays on your computer](docs/your-data.md#privacy).

<p align="center">
  <img src="docs/images/loop.webp" alt="A line loops while the learner speaks. Their pitch is drawn in pink over the green pitch of the original, and in the second round it fits much better." width="100%">
</p>

## What it does

### Practice a line until it fits

Listen and repeat, speak along, or loop one line while your pitch appears live over the original. Each take is graded on
melody, rhythm and sound, and Yokuyo tells you where your pitch went another way. A deep voice can match a high one,
because only the shape of the melody counts. [More about practicing](docs/practice.md)

<img src="docs/images/practice.png" alt="A graded take: 70 points, with bars for melody, rhythm and sound, and a hint where the pitch fell although the original rises" width="100%">

### Watch, and look words up as you go

Watch with Japanese subtitles, pitch accents above the words, and a dictionary that opens when you point at one. Words can
light up as they are spoken, and be marked by how well you know them, in your own colors. Signs and songs in `.ass`
subtitles keep their own look. Works with your files, YouTube downloads and your own Jellyfin server, finds
Japanese subtitles on [Jimaku](https://jimaku.cc), and takes
lines from [asbplayer](https://github.com/asbplayer/asbplayer). [More about watching](docs/watching.md)

<img src="docs/images/watch.png" alt="Watching a video with Japanese subtitles. The word 発音 is looked up, with its reading, its flat pitch pattern and its meaning." width="100%">

### Read books, and see which words you know

Add EPUB books, saved web pages or plain text. Read them from top to bottom or left to right, with furigana, fonts and page length as you like them.
Words show the same statuses as in your videos, and you can hear any sentence and practice it. [More about reading](docs/reading.md)

### Learn the words and the sounds

<table>
  <tr>
    <td width="50%"><img src="docs/images/dictionary.png" alt="The dictionary, open at 桜, with its pitch drawn as a line"></td>
    <td width="50%"><img src="docs/images/sound.png" alt="The page for う: a drawing of the mouth, and a chart with a dot that follows your voice"></td>
  </tr>
  <tr>
    <td valign="top">A dictionary of 124,000 words with Tokyo pitch accents. It works offline, takes your own Yomitan dictionaries and your own pictures for words, and makes Anki cards, also of all the words to learn in a video or book at once. <a href="docs/words.md">More about words</a></td>
    <td valign="top">Lessons that train your ear for pitch and length, and a page for each sound that shows where the tongue goes. <a href="docs/lessons.md">More about lessons</a></td>
  </tr>
</table>

**Also in it:** daily review of the words that went badly · a playlist of lines to loop · copying one speaker's voice ·
typing any sentence and hearing it said · subtitles written by Whisper on your own computer · habits in your pitch, week by week ·
shortcuts for keys and mouse buttons that you can change.

### Make it yours

21 themes, among them Catppuccin, Gruvbox, Nord, Tokyo Night and Rosé Pine. What you don't use, you can turn off.

<img src="docs/images/themes.webp" alt="The same line in four themes: Light, Sakura, Catppuccin Mocha and Gruvbox" width="100%">

## Download

Get the newest file for your computer from [Releases](https://github.com/NovaKing001/yokuyo/releases/latest). No account is needed.

| Your computer | The file to get |
|---|---|
| Windows 10 or 11 | `Yokuyo-…-windows-x64.exe` |
| Mac with Apple silicon (M1 or newer) | `Yokuyo-…-mac-arm64.dmg` |
| Mac with an Intel processor | `Yokuyo-…-mac-x64.dmg` |
| Linux, 64-bit, Intel or AMD | `Yokuyo-…-linux-x86_64.AppImage` |

**Windows and Mac** warn you the first time, because Yokuyo isn't signed with a paid certificate.
[Install](docs/getting-started.md#install) shows what to press.

**Linux**: make the file executable and start it, in the folder where you saved it:

   ```sh
   chmod +x Yokuyo-*.AppImage
   ./Yokuyo-*.AppImage
   ```

With several versions in that folder, type the whole name of the one you want. If it stops with an error about FUSE, add `--appimage-extract-and-run` to the end of the second line. For anything else, see
[Yokuyo doesn't start](docs/troubleshooting.md#yokuyo-doesnt-start).

## Run it from source

Needs Node 22 or newer.

```sh
git clone https://github.com/NovaKing001/yokuyo
cd yokuyo
npm install
npm run build
npm start
```

| Command | What it does |
|---|---|
| `npm run dev` | Reloads as you edit |
| `npm test` | Runs the tests |
| `npm run whisper` | Builds whisper.cpp for the app. What it needs is at the top of `scripts/build-whisper.sh`. Without it, everything but Whisper works |
| `npm run voice` | Builds the small program behind **Say anything**. Needs a C compiler |
| `npm run dist` | Makes an AppImage and a tar.gz in `dist/` |
| `npm run dist:dev` | Makes "Yokuyo Dev" in `dist/dev/`: the same app with its own data, which starts empty with every build. Its Testing menu starts over as a new user |
| `npm run dist:win`, `npm run dist:mac` | Makes the installer for Windows or the `.dmg` for a Mac, each on its own system. `.github/workflows/apps.yml` does both on GitHub |

<details>
<summary>Where things are in the code</summary>

| Folder | What it does |
|---|---|
| `src/main`, `src/preload` | Files, library, yt-dlp, ffmpeg, subtitles, Anki |
| `src/main/dictionaries` | Adding Yomitan dictionaries, making them safe, and searching them |
| `src/main/asbplayer` | The connection to asbplayer, and the recordings that come over it |
| `src/main/jellyfin` | Signing in to a Jellyfin server, browsing it, and playing from it without showing its key to the page |
| `src/main/jimaku` | Reading the title and episode from a file name, and finding subtitles for them on jimaku.cc |
| `src/main/whisper` | Model downloads, running whisper.cpp, lines and word times |
| `src/main/voice`, `native/voice.c` | Download of the synthetic voice, and talking to VOICEVOX |
| `src/main/anki.ts`, `known.ts` | Making cards, those that wait for Anki, and how well words are known |
| `src/engine` | Pitch tracking, Japanese text, scoring |
| `src/renderer` | Interface. Colors are in `styles/tokens.css` and `styles/themes.css` |
| `src/renderer/src/watch`, `popup`, `jellyfin` | The Watch page, the pop-up dictionary and the Jellyfin pages |
| `src/shared/types.ts` | The contract between the three |
| `public/dict`, `public/lessons`, `public/sounds` | Word lists and recordings, with their licenses. `scripts/build-meanings.mjs` renews the meanings |
| `licenses` | License texts of the libraries. `scripts/build-licenses.mjs` renews them |

</details>

## Help and bugs

Look in [Troubleshooting](docs/troubleshooting.md) first. If that doesn't help,
[open an issue](https://github.com/NovaKing001/yokuyo/issues). [What to put in it](docs/troubleshooting.md#reporting-a-problem)

## License

Yokuyo is free software under the [GNU General Public License, version 3 or later](LICENSE): you may use, study, change and
share it, and versions you share have to stay under the same license.

Recordings, dictionaries, voices and programs by others keep their own licenses. They are all listed in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Special thanks to Kanji alive, Kanjium, JMdict, WaniKani, VOICEVOX,
SwiftF0, whisper.cpp, ffmpeg and yt-dlp.

Only download videos you have the right to use.
