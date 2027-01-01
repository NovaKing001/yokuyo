# What Yokuyo is made with

Yokuyo's own code is under the [GNU General Public License, version 3 or later](LICENSE). It comes with, or
downloads when you ask for it, work by other people that keeps its own license. This page lists it all.

## Data and recordings that come with the app

| What | From | License | More |
|---|---|---|---|
| Pitch accents | [Kanjium](https://github.com/mifunetoshiro/kanjium) by mifunetoshiro and contributors | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Changes made](public/dict/ACCENTS-LICENSE.txt) |
| Word meanings | [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) by the Electronic Dictionary Research and Development Group, by way of [jmdict-simplified](https://github.com/scriptin/jmdict-simplified) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Changes made](public/dict/MEANINGS-LICENSE.txt) |
| Dictionary for splitting sentences into words | IPADIC by the Nara Institute of Science and Technology | [Its own license](public/dict/IPADIC-LICENSE.txt) | |
| Recordings in Lessons and Sounds | [Kanji alive](https://github.com/kanjialive/kanji-data-media) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | [Lessons](public/lessons/LICENSE.txt), [Sounds](public/sounds/LICENSE.txt) |
| Four recordings in Lessons | [WaniKani by Tofugu](https://github.com/tofugu/japanese-vocabulary-pronunciation-audio) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Lessons](public/lessons/LICENSE.txt) |
| Synthetic words in Lessons | [VOICEVOX Nemo](https://voicevox.hiroshiba.jp/nemo/) | [VOICEVOX Nemo's terms](https://voicevox.hiroshiba.jp/nemo/term/) | Not to be used for machine learning |
| The starter lesson "First lines" | Synthetic voice made with Open JTalk and the HTS voice "Mei" by the MMDAgent Project Team, Nagoya Institute of Technology | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | |
| The model that finds the pitch of a voice | [SwiftF0](https://github.com/lars76/swift-f0) by Lars Nieradzik | [MIT](public/models/swift-f0.LICENSE) | |
| The model that finds where each kana starts | Trained for Yokuyo on the HTS voices "Mei" and "NIT ATR503 M001" | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) voices | [Notice](public/models/phone-model.NOTICE.txt) |
| Letters of the app, and of books | Zen Maru Gothic and Zen Old Mincho | [SIL Open Font License 1.1](licenses/libraries.txt) | |
| Letters for signs whose own font is missing | Liberation Sans, by way of JASSUB | [SIL Open Font License 1.1](licenses/libass.txt) | |
| Letters for IPA | Andika by SIL International, cut down and renamed | [SIL Open Font License 1.1](src/renderer/src/assets/ipa-font.LICENSE.txt) | |

If you pass on the pitch accents, the meanings or `public/lessons/lessons.json`, or something made from them, CC BY-SA
asks you to credit the source and to use the same license.

The averages behind the accent of a single word were measured on recordings by Kanji alive. The checks of vowels and
consonants were fitted on recordings from [Mozilla Common Voice](https://commonvoice.mozilla.org) (CC0),
[FLEURS](https://huggingface.co/datasets/google/fleurs) by Google (CC BY 4.0) and Kanji alive (CC BY 4.0). The melodies of
the speaker accent check follow textbook rules and hold no speech data. Its limits were tested with the JSUT and JMD corpora
(Saruwatari Lab, University of Tokyo), FLEURS and a set of dialect readings. Apart from the Kanji alive recordings listed
above, none of these recordings are included.

## Programs that come with the app

| What | License | Source |
|---|---|---|
| [Electron](https://www.electronjs.org), with Chromium and Node.js | MIT and others, see `LICENSE.electron.txt` and `LICENSES.chromium.html` in the app | [electron/electron](https://github.com/electron/electron) |
| [ffmpeg](https://ffmpeg.org), through [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) | GPL 3 | Version and parts: `ffmpeg.README` next to the program. Source: [ffmpeg 7.0.2](https://ffmpeg.org/releases/), and the builds by [John Van Sickle](https://johnvansickle.com/ffmpeg/release-source) (Linux), [Gyan Doshi](https://www.gyan.dev/ffmpeg/builds/) (Windows), [OSXExperts](https://osxexperts.net/) (Mac with Apple silicon) and [evermeet.cx](https://evermeet.cx/ffmpeg/) (Mac with Intel) |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | MIT | Built by [`scripts/build-whisper.sh`](scripts/build-whisper.sh) |
| [Silero VAD](https://github.com/snakers4/silero-vad) | MIT | Comes with whisper.cpp |

ffmpeg and whisper.cpp are separate programs that Yokuyo starts.

Signs and songs of `.ass` subtitles are drawn by [libass](https://github.com/libass/libass) (ISC), through
[JASSUB](https://github.com/ThaUnknown/jassub) (MIT), with FreeType, HarfBuzz, FriBidi (LGPL 2.1 or later) and Brotli inside.
The license texts, and where the source is, are in [licenses/libass.txt](licenses/libass.txt).

The JavaScript libraries inside the app, such as React, ONNX Runtime Web, kuromoji and hls.js, are listed with their full
license texts in [licenses/libraries.txt](licenses/libraries.txt).

## What the app downloads when you ask for it

These don't come with Yokuyo. They are fetched from their makers, the first time you use the part that needs them.

| What | When | License |
|---|---|---|
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | First YouTube download | Unlicense; the ready-made program as a whole [GPL 3 or later](https://github.com/yt-dlp/yt-dlp#licensing) |
| [Whisper models](https://huggingface.co/ggerganov/whisper.cpp) by OpenAI | You download a model | MIT |
| [VOICEVOX CORE](https://github.com/VOICEVOX/voicevox_core) | You download the synthetic voice | MIT |
| [VOICEVOX ONNX Runtime](https://github.com/VOICEVOX/onnxruntime-builder) | With the voice | Its own terms, stored with the download. Not open source |
| [VOICEVOX Nemo voices](https://github.com/VOICEVOX/voicevox_vvm) | With the voice | [Their own terms](https://voicevox.hiroshiba.jp/nemo/term/). Credit "VOICEVOX Nemo" when you share what they say |
| [Open JTalk dictionary](https://github.com/r9y9/open_jtalk) | With the voice | BSD |

## Pictures on the GitHub page

The screenshots show the app with a scene drawn for this page and the synthetic starter lesson. No film, video or real
person's voice is in them. The mouth pictures in the app were drawn for Yokuyo.
