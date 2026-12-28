# 抑揚 Yokuyo

Practise Japanese pronunciation by matching the pitch of real speech, karaoke style.

Bring in a video or audio file from YouTube or your own folders, pick a line, say it, and see your
pitch drawn over the original. Each take is graded on melody, rhythm and sound.

## Download

For 64-bit Linux on Intel or AMD:

1. Get the newest `.AppImage` file from [Releases](https://github.com/NovaKing001/yokuyo/releases/latest). No account is needed.
2. Make it executable: in your file manager's Properties, or with `chmod +x Yokuyo-*.AppImage`.
3. Double-click it, or run it in a terminal: `./Yokuyo-1.8.0-linux-x86_64.AppImage`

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

**Check their accent**, on the same page, compares the nouns in someone's recordings with the Tokyo dictionary. It answers
"mostly matches Tokyo", "often differs", "possibly Kansai" or "not sure", and lists the words that differed so that you
can listen yourself. It needs 40 words and Japanese
subtitles that fit the sound. In a test with recordings of single speakers, standard speech was never said to differ, and
came out as "mostly matches Tokyo" about four times in five. Strong regional accents were often noticed, and otherwise
"not sure". One speaker from Hiroshima, whose accent is close to Tokyo's, was wrongly said to differ. Pitch alone can't
tell which region someone is from, so "possibly Kansai" always needs words such as へん, ねん or あかん too.
It has only been tested on clean recordings, not on videos with music or several people.

## Review

The words you scored lowest on come back as cards, at most five new ones a day. You hear the word in its own line and say
it. A word that goes well (80 or more) comes back after 1, 3, 7, 16 and 35 days and then counts as learned; under 65
it starts over. Only the first try of a day counts. Words you save from the dictionary come on top of the five.

## Dictionary

Look up a word in kanji, kana, romaji or English, and see its Tokyo pitch pattern, how it is said and what it means.
About 124,000 words are in it, and it works offline. Hear a word from a real recording where there is one, or from the
synthetic voice, which says nouns with が because 橋 and 端 differ in nothing else. **Save to review** puts the word into
your daily review. In a video, pick a word in the subtitles and press W: its entry opens, together with how the pitch
moves in that very line, and saving it keeps the original voice.

**Your own dictionaries.** Under Dictionaries in Settings you can add any dictionary made for Yomitan or Yomichan, such as
Japanese ones that explain words in Japanese: choose the .zip file as it is, or drop it on the window. You can use
several at once, put them in the order you like, and turn the English meanings off. If a dictionary has pitch accents of
its own, they are shown next to its name. The accents above the subtitles, the synthetic voice and the grading keep using
the built-in ones. Words that only your dictionaries have can be looked up too. Yokuyo comes with no such dictionaries.
Dictionaries that hold only frequencies or single kanji can't be used, and a dictionary's own styling is left out.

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

**Say the pairs too.** Where two words differ only in pitch, such as 雨 and 飴, you can also say both. Yokuyo tells you which
word came across, draws your melody over the original's, and says "this could be either word" when it isn't sure. On 5,300
single words recorded by native speakers it named the wrong one of two words in 1 to 6 of 100 cases, most often in
longer words. A narrow or a deep voice is fine. It has not been measured on learners.

**Long or short?** has pairs such as おばさん and おばあさん, 取る and 通る, 音 and 夫. Pick the word you hear, or say both and see
how long your beats are. The app judges length only, by comparing you with recordings of both words, and says "in
between" when it isn't sure. On real recordings of other speakers it was sure about two times in three, and then right
about 19 times in 20. It has not been measured on learners.

**The accent of a single word.** When you practise one word of a line, the result also says whether its accent was right:
"You dropped after し. The word stays up." This works for words of two to four kana and never changes the score. In a test
it called a right accent wrong in at most 3 of 100 cases, noticed about half to three quarters of the wrong ones, and said
"not clear enough to judge" for most of the rest.

## Sounds

The second tab of Lessons is about the sounds themselves: where the tongue goes, how it differs from the nearest English
sound, and real words to compare with. The signs are IPA, an alphabet for sounds. To see them under subtitles
too, turn on **IPA** in Settings or under the eye button.

- **Vowels**: hold one, and a dot shows where it lies on the vowel chart. The chart allows for the height of your voice.
- **つ ち し ず ふ ひ ら**: say a word, and Yokuyo tells you whether the sound came across, or what it sounded like
  instead. It often says "not clear enough to tell", because it only speaks up when it is fairly sure. On real recordings of native
  speakers saying single words it wrongly faulted a right sound in 1 to 4 of 100 cases, and let a wrong one pass in up to 5. In
  running speech it was wrong more often, so it is only used on single words. It has not been measured on learners.
- **ん and っ**: how long they last is what counts, so they lead to the length practice.
- For all other sounds only your ear judges: hear the word, say it, hear yourself.

The mouth pictures were drawn for Yokuyo and are simplified. The tab links to MRI films of real speakers.

## Say anything

Type a sentence, and a synthetic voice (VOICEVOX Nemo, downloaded once, 109 MB) says it on your own computer.
You see the accents it will use and can move them, then practise the sentence like any other line.
The voice can guess an accent or a reading wrong. Linux on Intel or AMD only.

## Practise by ear

Press H or **By ear** and the text of every line disappears, with only its melody and a dot for each kana left.
Listen, say the line, and then the text appears with the words you missed underlined. Click one to hear it in the
original and in your recording. In Speak along the text appears at the end of the round. With a Whisper model,
Yokuyo goes by what Whisper heard. Without one, it marks only the words that your recording has no sound for, and
you compare the rest yourself. None of this changes the score.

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

Space play, R record, ←/→ previous/next line, A original, S yours, C yours corrected, D both, L loop, [ ] speed, F focus, G by word, W look up, M mute, T metronome, V emulate, ↑/↓ volume, ? all of them.

## Where things are

| Folder | What it does |
|---|---|
| `src/main`, `src/preload` | Files, library, yt-dlp, ffmpeg, subtitles, Anki |
| `src/main/dictionaries` | Adding Yomitan dictionaries, making them safe, and searching them |
| `src/main/whisper` | Model downloads, running whisper.cpp, lines and word times |
| `src/main/voice`, `native/voice.c` | Download of the synthetic voice, and talking to VOICEVOX |
| `public/lessons` | Sounds and data of the listening lessons, with their licences |
| `public/sounds` | Words for the Sounds tab, with their licence |
| `src/engine` | Pitch tracking, Japanese text, scoring |
| `public/dict` | Word lists for reading, accents and meanings, with their licences. `scripts/build-meanings.mjs` renews the meanings |
| `src/renderer` | Interface. Colours are in `styles/tokens.css` |
| `src/shared/types.ts` | The contract between the three |

Your library is in `~/.config/Yokuyo`. Local files are played from where they are and never changed.

## Credits

SwiftF0 pitch model (MIT), kuromoji and IPADIC, pitch accents from Kanjium (CC BY-SA 4.0),
meanings from [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) by the Electronic Dictionary Research and Development Group (CC BY-SA 4.0),
Zen Maru Gothic (OFL), yt-dlp, ffmpeg (GPL), yauzl (MIT),
whisper.cpp and Silero VAD (MIT).
The melodies of the accent check follow textbook rules and hold no speech data. Its limits were tested with the JSUT and JMD corpora (Saruwatari Lab, University of Tokyo), FLEURS (Google, CC BY 4.0) and a set of dialect readings; none of them is included.
Lessons: recordings from Kanji alive (CC BY 4.0) and WaniKani by Tofugu (CC BY-SA 4.0), and VOICEVOX Nemo.
The averages behind the accent of a single word were made from 5,300 recordings by Kanji alive (CC BY 4.0).
Sounds: recordings from Kanji alive (CC BY 4.0). The checks of vowels and consonants were fitted on recordings from
Mozilla Common Voice (CC0), FLEURS by Google (CC BY 4.0) and Kanji alive (CC BY 4.0). IPA letters: Andika by SIL (OFL), cut down and renamed.
Synthetic voice: VOICEVOX Nemo with VOICEVOX CORE (MIT), VOICEVOX ONNX Runtime (its own terms, stored with the
download) and the Open JTalk dictionary (BSD). The starter lesson is a synthetic voice made with Open JTalk.
Only download videos you have the right to use.
