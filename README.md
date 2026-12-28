# 抑揚 Yokuyo

Practice Japanese pronunciation by matching the pitch of real speech, karaoke style.

Bring in a video or audio file from YouTube or your own folders, pick a line, say it, and see your
pitch drawn over the original. Each take is graded on melody, rhythm and sound.

## Download

For 64-bit Linux on Intel or AMD:

1. Get the newest `.AppImage` file from [Releases](https://github.com/NovaKing001/yokuyo/releases/latest). No account is needed.
2. Make it executable: in your file manager's Properties, or with `chmod +x Yokuyo-*.AppImage`.
3. Double-click it, or run it in a terminal: `./Yokuyo-1.10.1-linux-x86_64.AppImage`

If it stops with an error about FUSE, add `--appimage-extract-and-run` to the end of that command.
There is no ready-made Windows or Mac version yet.

## Run it from source

    npm install
    npm run build
    npm start

`npm run dev` reloads as you edit. `npm run dist` makes an AppImage and a tar.gz in `dist/`.
`npm run whisper` builds whisper.cpp for the app first (needs git, cmake, a C++ compiler and, for the
graphics card, a few Vulkan packages listed at the top of `scripts/build-whisper.sh`); without it everything but
Whisper works.
`npm run voice` builds the small program behind **Say anything** (needs a C compiler).
Needs Node 22 or newer. ffmpeg comes with the app; yt-dlp is downloaded on the first YouTube download.

## Three ways to practice

- **Listen, then repeat**: the line plays, then you say it on your own.
- **Speak along**: you talk over the original while lines roll by, and each one is graded. Use headphones,
  or the microphone will hear the original too. Each kana lights up as you say it: gold when you follow the
  melody, pink with an arrow when you are too high or too low, with a running melody score and a streak.
- **Loop**: one line, or the words you picked, comes round again and again: 20 times, for some minutes, or until you
  stop it. You shadow it and see your pitch over the original as you speak, with the round before in a paler
  color. Nothing is graded or saved. Behind the button next to **Loop this line** the original can also fade out over the
  rounds until you are on your own, or start slow and get faster as you match it. Afterwards the words you kept
  missing are offered as the next loop. **Before and after** records the line once before the loop and once after it, and
  puts the two side by side. These two takes are graded, but not saved and not counted anywhere.
  **Hide the graph in some rounds** leaves only the text in every third round, and shows its melody when it is over.

**Loops**, a page of its own, does this with many lines: each one comes round 10 times (or as often as you like), then the
next one starts by itself. Put a line, or the words you picked, into the list with **P** or the button next to it, from
any recording. Or let Yokuyo take the ten lines you score lowest on. To hide the page and the buttons, turn off **Loop
playlist** in Settings, under Practice.

To see your pitch in the same way whenever the original plays, turn on **Show my pitch while the original plays** under
the eye button. **Play the original while I'm recorded**, in the same place, keeps it going softly under your voice in
Listen, then repeat; its volume can be set. Use headphones for all of these.

Pick words to work on just that part of a line: click a word to hear it, Shift+click or drag for more, then
press R. **By word** (G) shows one dot per kana for the original and for you, for one take or the middle of all.

**Split a line** (X, or the scissors beside it): click between any two characters to cut there, listen to each piece and
move the cut if it is a little off. Pick words first, and X makes them a line of their own. **Edit** (E) corrects the
text and the times, and joins a line with the one before or after it. Every change can be undone right after it, and
subtitles that came from a file or from YouTube stay as they are: the changed lines go into a track called "Edited".

**Metronome** (T, or the eye menu): a soft tick on each kana as the original speaker says it, or a steady beat at
the pace of the line. The beat is also shown under the melody, so it works with the ticks turned off.

After a take, **Corrected** (C) plays your own voice with the original's pitch: same words, same timing, only the
melody changed. To hear it after your real take every time, turn on **Correct my pitch too** in Settings or under
the eye button. **Then and now** plays your first take of a line and then this one.

## Lines from your browser, with asbplayer

If you watch with [asbplayer](https://github.com/asbplayer/asbplayer) (1.24 or newer), press **asbplayer** in the library. The page
shows the subtitles of the video in your browser and follows along. Choose a line: asbplayer plays it once to
record it, and it opens in Yokuyo, translation included. Lines of one video are kept together as one recording. No Anki card is made.
Under **Lines I mined** are the last lines you mined in asbplayer, with the sound they were recorded with.

To connect the two, turn the connection on in Yokuyo, then turn on **Enable WebSocket client** under Misc in asbplayer's
settings, with the address `ws://127.0.0.1:8766/ws`. In Chrome, also click the asbplayer button at the top right of the browser once for
each tab, or it isn't allowed to record sound. Good to know:

- The asbplayer add-on for Anki uses the same address, so only one of the two can be connected at a time.
- Sites that protect their sound against recording can't be used.
- asbplayer's mining history has to be on (it is unless you set its size to 0). Yokuyo takes up one place in it.
- Yokuyo only accepts connections from browser extensions on your own computer, and only while this is turned on.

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

**Lines you looped**, further down on the same page, come up the day after you looped them three times or more, and then
after 3, 7, 16 and 35 days while they go well. You see the text and say it from memory, with no sound and no graph, because
following the graph shows how well you follow it and not what you have learned. The first take counts. The score stands
next to your last one with the graph, if that was graded in the same way. These lines are not in the number at the top of
the window. To turn this off, use **Check me the next day** in Settings, under Practice.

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

The four pitch patterns have the same colors everywhere: 平板 heiban is blue, 頭高 atamadaka orange,
中高 nakadaka purple and 尾高 odaka green. The colors can be changed with Custom CSS.

**Say the pairs too.** Where two words differ only in pitch, such as 雨 and 飴, you can also say both. Yokuyo tells you which
word came across, draws your melody over the original's, and says "this could be either word" when it isn't sure. On 5,300
single words recorded by native speakers it named the wrong one of two words in 1 to 6 of 100 cases, most often in
longer words. A narrow or a deep voice is fine. It has not been measured on learners.

**Long or short?** has pairs such as おばさん and おばあさん, 取る and 通る, 音 and 夫. Pick the word you hear, or say both and see
how long your beats are. The app judges length only, by comparing you with recordings of both words, and says "in
between" when it isn't sure. On real recordings of other speakers it was sure about two times in three, and then right
about 19 times in 20. It has not been measured on learners.

**The accent of a single word.** When you practice one word of a line, the result also says whether its accent was right:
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
You see the accents it will use and can move them, then practice the sentence like any other line.
The voice can guess an accent or a reading wrong. Linux on Intel or AMD only.

## Practice by ear

Press H or **By ear** and the text of every line disappears, with only its melody and a dot for each kana left.
Listen, say the line, and then the text appears with the words you missed underlined. Click one to hear it in the
original and in your recording. In Speak along the text appears at the end of the round. With a Whisper model,
Yokuyo goes by what Whisper heard. Without one, it marks only the words that your recording has no sound for, and
you compare the rest yourself. None of this changes the score.

## Whisper

Optional: download a model in Settings, and Whisper listens to Japanese on your own computer. It can

- write subtitles for a recording that has none. Press E on a line to correct it. Tick it when you download a
  video, and it starts by itself once the download is done. If there is no model yet, it downloads one first.
- cut the lines it writes into natural phrases, going by the grammar and the pauses in the voice. This is on unless
  you turn it off in Settings or next to the button. **Cut into natural phrases** under Subtitles does the same for
  subtitles you already have, and keeps the old ones.
- time each word of subtitles that come without word times.
- show what it heard in your takes, next to the score. It never changes the score: Whisper guesses the word
  you meant, so it can't judge pronunciation, and it can be wrong.

A graphics card (GPU) is recommended: Whisper is much faster on it. It works with AMD, Intel and NVIDIA cards through
their Vulkan drivers, and is on by default (Settings, Whisper). Without a usable card, Whisper runs on the processor;
the Small model is the best choice there.

## How the grade works

- **Melody (55%)** compares the shape of your pitch with the original, each relative to the speaker's own
  middle note. A deep voice can match a high one. The live marks in Speak along work the same way; the full grade
  looks at the whole recording, so it can be a little kinder or stricter than they were.
- **Rhythm (25%)** compares how long each kana lasts.
- **Sound (20%)** is a rough comparison of the audio itself. It can't tell you which vowel was wrong.

Strictness is in Settings. Song mode compares actual notes, for singing.
Loud music or people talking over each other make the original's pitch curve less reliable.

## Watch

Press **Watch** beside a video for a big picture with the subtitles over it. Go line by line, hear a line again, stop after
each line, or skip the parts where nobody speaks. Subtitles that come too early or late are moved with , and . or, in one
go, with B at the moment a line begins. P takes the line you just heard to Practice, and L loops it there. No pitch is
measured while you watch, so this needs less memory than Practice.

**Pop-up dictionary.** Point at a word, and its meaning and pitch open beside it while the video waits. It works inside
definitions too, and in Practice while you hold Shift. Every dictionary you added is used, also for longer phrases that
only it has. In Settings you can make it open only with a key or a click.

**Jellyfin.** Turned on in Settings, Yokuyo signs in to your own Jellyfin server with your password or Quick Connect,
shows its libraries, and plays from it with its subtitles, in Japanese where a video has several languages. What you
watched counts on the server too. Nothing is stored on your computer until you practice a video: then its sound is
fetched once. The password isn't kept, and the sign-in is encrypted if your desktop has a password store.

Watch mode, the pop-up dictionary and Jellyfin each have a switch in Settings.

## Anki cards

With Anki open and the [AnkiConnect](https://ankiweb.net/shared/info/2055492159) add-on, any line, or any word in it, becomes a card with its
sentence, sound, picture, reading, meaning and pitch. Settings can make a deck and a note type for you, or fill the fields of your own.
You can check a card before it is added, take it back, and go on making cards while Anki is closed: they wait and are added later.

## Known words

Switch it on in Settings to mark the words of a subtitle that you don't know well yet: with a line under the word, by coloring the word itself, or both. Each of the six levels has its own color and a name you can change. The levels come from what you mark
yourself, from the words you marked in asbplayer (its settings, **Annotation**, **Export Words**), and from your Anki cards, which are only read.

## Shortcuts

Space play, R record, P into the loop playlist, ←/→ previous/next line, A original, S yours, C yours corrected, D both, L loop, [ ] speed, F focus, G by word, W look up, M mute, T metronome, V emulate, ↑/↓ volume, E edit, X split, Shift+C Anki card, Alt+C look at the card first, K known word, ? all of them.

Watching: Space, ←/→, A, [ ], ↑/↓, M and ? as above, C Anki card, P practice, L loop, S subtitles, T translation, O how to play, V list of lines, F full screen. Hold Shift to look up the word under the pointer.

Every one of them can be changed in Settings, Shortcuts, or in the list that ? opens: click a key and press the new one. A shortcut can have several keys, or none.

## Themes

Settings, Look has 21 themes: Yokuyo's own dark and light, Sumi (black) and Sakura (pink), the four Catppuccin flavors, Kanagawa, Tokyo Night,
Rosé Pine, Gruvbox, Everforest, Nord, Dracula, One Dark and Solarized. Some colors are moved a little from the original palettes, so that the graph
and the pitch patterns stay easy to read. Custom CSS goes on top of any of them.

## Parts of Yokuyo

Under **Parts of Yokuyo** in Settings you can switch off what you don't use: Review, Loops, Dictionary, Lessons, Sounds, Say anything, Speakers,
Progress, Watch, the pop-up dictionary, Jellyfin and asbplayer. A part that is off leaves the menu and nothing of it is loaded. What you saved
there stays, and is back when you switch the part on again.

## Memory

The dictionary and the pitch model take a few hundred MB. Yokuyo loads them when something needs them and gives the memory back about two
minutes after they were last used. The next look-up or practice then takes about two seconds longer to start. **Free memory when resting** in
Settings, Memory turns this off.

## Where things are

| Folder | What it does |
|---|---|
| `src/main`, `src/preload` | Files, library, yt-dlp, ffmpeg, subtitles, Anki |
| `src/main/dictionaries` | Adding Yomitan dictionaries, making them safe, and searching them |
| `src/main/asbplayer` | The connection to asbplayer, and the recordings that come over it |
| `src/main/jellyfin` | Signing in to a Jellyfin server, browsing it, and playing from it without showing its key to the page |
| `src/main/whisper` | Model downloads, running whisper.cpp, lines and word times |
| `src/main/voice`, `native/voice.c` | Download of the synthetic voice, and talking to VOICEVOX |
| `public/lessons` | Sounds and data of the listening lessons, with their licenses |
| `public/sounds` | Words for the Sounds tab, with their license |
| `src/engine` | Pitch tracking, Japanese text, scoring |
| `public/dict` | Word lists for reading, accents and meanings, with their licenses. `scripts/build-meanings.mjs` renews the meanings |
| `src/main/anki.ts`, `known.ts` | Making cards, those that wait for Anki, and how well words are known |
| `src/renderer/src/watch`, `popup`, `jellyfin` | The Watch page, the pop-up dictionary and the Jellyfin pages |
| `src/renderer` | Interface. Colors are in `styles/tokens.css` |
| `src/shared/types.ts` | The contract between the three |

Your library is in `~/.config/Yokuyo`. Local files are played from where they are and never changed.

## Credits

SwiftF0 pitch model (MIT), kuromoji and IPADIC, pitch accents from Kanjium (CC BY-SA 4.0),
meanings from [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) by the Electronic Dictionary Research and Development Group (CC BY-SA 4.0),
Zen Maru Gothic (OFL), yt-dlp, ffmpeg (GPL), yauzl (MIT), ws (MIT), hls.js (Apache-2.0),
whisper.cpp and Silero VAD (MIT).
The melodies of the accent check follow textbook rules and hold no speech data. Its limits were tested with the JSUT and JMD corpora (Saruwatari Lab, University of Tokyo), FLEURS (Google, CC BY 4.0) and a set of dialect readings; none of them is included.
Lessons: recordings from Kanji alive (CC BY 4.0) and WaniKani by Tofugu (CC BY-SA 4.0), and VOICEVOX Nemo.
The averages behind the accent of a single word were made from 5,300 recordings by Kanji alive (CC BY 4.0).
Sounds: recordings from Kanji alive (CC BY 4.0). The checks of vowels and consonants were fitted on recordings from
Mozilla Common Voice (CC0), FLEURS by Google (CC BY 4.0) and Kanji alive (CC BY 4.0). IPA letters: Andika by SIL (OFL), cut down and renamed.
Synthetic voice: VOICEVOX Nemo with VOICEVOX CORE (MIT), VOICEVOX ONNX Runtime (its own terms, stored with the
download) and the Open JTalk dictionary (BSD). The starter lesson is a synthetic voice made with Open JTalk.
Only download videos you have the right to use.
