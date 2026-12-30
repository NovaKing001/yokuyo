## 1.16.2

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.16.2)

### Watch: how to play is at the top

- The ways to play and the Practice button are in the top bar now.
- **Pause for certain words** is one of them. It used to be only a setting, so the buttons showed something else while it was on. The button and the setting now always change together.
- "Skip the gaps too", below that setting, jumps over the parts where nobody speaks as well.
- If both Stop after each line and the pause for certain words were on, only the lines with those words pause now.

Not tested: Jellyfin with this version.

## 1.16.1

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.16.1)

### Cries are one word

- うわっ, ぐうっ, はぁ, えへへ and other cries, sighs and laughs are one word now. They used to be cut up, or taken for words that only sound alike.
- They count as ignored by themselves. "Ignore cries, sighs and laughs" in Settings, Known words, turns that off.
- A word cut off with っ is found again: はいっ is はい, not 入る.
- The pop-up now takes a sentence apart just like the line it is in, so a status you set shows on the same word.

## 1.16.0

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.16.0)

### Words that follow their parent words

- **Parent words.** A word can follow another one and show its status, until you give it its own. Yokuyo links verbs like 書ける to 書く by itself. You can link any word in the pop-up, change the parent or remove it. "Follow parent words" in Settings, Known words, turns it off.
- **One form with its own status.** "Only 食べた" in the pop-up gives just that form a status.
- 食べられる and 食べさせる are now one word with 食べる. The られる had a status of its own before.
- A word in kana now matches a card in kanji if nothing else could be meant: かばん shows the status of 鞄.
- The word statuses are now at the bottom of the pop-up and stay in view while you scroll.

Not tested: a real Anki collection, and a large word list imported from asbplayer.

## 1.15.0

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.15.0)

### Japanese subtitles from Jimaku

- **Find on Jimaku.** Yokuyo can look up Japanese subtitles for anime and Japanese dramas on [jimaku.cc](https://jimaku.cc). The button is in Watch, under Subtitles, and in the Subtitles dialog in Practice. It works out the title, season and episode from the file or from Jellyfin, and puts the best match first. You can correct the title and episode yourself.
- **Get them by itself.** A switch in Settings, Jimaku, fetches them for new videos without asking. It is off by default.
- **You need your own free key.** Make one on [your Jimaku account page](https://jimaku.cc/account) and paste it in Settings, Jimaku. It stays on your computer. The whole part can be switched off.

### Frequency dictionaries

- Frequency dictionaries made for Yomitan can be added in Settings, Dictionaries.
- `{frequencies}` lists how common a word is on your Anki cards, and `{frequency-harmonic-rank}` makes one number of it to sort by. "Suggest from my cards" fills in both for Kiku.
- A dictionary you added before this version has to be added again if it also holds frequencies.

Not tested: the real jimaku.cc (a stand-in that follows its public source was used), and real frequency dictionaries.

## 1.14.3

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.14.3)

### Anki cards your way

- **Any text in a field.** Type whatever you want, also HTML or a single letter that your card looks for. The plus beside each field adds what Yokuyo fills in. The names are those of Yomitan, so fields can be copied from there. What you had chosen before is carried over.
- **A dictionary for each field.** Put one dictionary in one field and all of them in another. Definitions have the shape that note types for Yomitan expect, so Kiku pages through them and shows the main one first.
- **Highlighted text in bold.** Drag over the part of a definition that matters and press "Card with this in bold". The main definition then comes from the dictionary you highlighted.
- **Suggest from my cards** fills in the fields by their names and by what your newest cards have in common. Your cards are only read.
- Also new: the word in bold in the sentence with furigana, the word said by the synthetic voice, and web links in definitions.

Not tested: a real collection, commercial Japanese dictionaries, and the word said by the synthetic voice on a card. Word frequencies are not supported, so those fields stay empty.

## 1.14.2

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.14.2)

- Google opens in the picture window. It stayed white before, because Yokuyo kept the page from moving on. Google may ask once whether you are a robot. Links inside Bing and いらすとや work now too.
- The hint box you see when resting the mouse on a picture or a button shows in front of the pop-up dictionary, not behind it.

Not tested: Google's results themselves. In our test the page got as far as its check for robots.

## 1.14.1

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.14.1)

**Pictures for words.** Give a word a picture of your own, and it shows whenever you look the word up. Press **Add a picture** in the pop-up dictionary or in a whole entry.

- Paste a copied picture. Ctrl+V works as soon as the pop-up is open.
- Search: free pictures from Wikimedia Commons show in the pop-up. Google, Bing and いらすとや open in a window inside Yokuyo, where you right-click a picture and choose "Use for" your word.
- Google and Bing can search with a word of yours after the looked-up one, such as 傘 イラスト. Type it beside the sites or in Settings, Pop-up dictionary. Yokuyo remembers it.
- Use this moment of the video, choose a file, or drop a picture on the pop-up.
- A click shows the picture large. Changing or removing one can be undone.
- Small beside the definition, or wide above it: Settings, Pop-up dictionary. Pictures can be turned off there.
- Anki cards get the picture too, in the field you set to "Word: your picture of it", or below the meaning. This has its own switch.

**Also new since 1.13.1** (from versions 1.13.2 and 1.14.0)

- When Watch pauses after a line, that line stays on screen. Before, the next one could already be showing. This also counts for Stop after each line.
- The word that made Watch pause is highlighted, and the keys for its status (0 to 5, I and K) work at once, without pointing at it. A word you move the mouse onto comes first.
- New: **Open the dictionary by itself**. When Watch pauses for a word, the pop-up dictionary opens there. It is off until you switch it on, under "Pause after lines with certain words" in the eye menu or in Settings under Watching.
- The lists of lines in Watch and Practice show the status of each word. **Also in the list of lines**, in Settings under Known words, turns that off.
- Furigana by word status is now in Settings under Watching. Practice shows furigana on every word again.
- By word status, books always show the furigana they print themselves, unless you turn that off in Settings under Books.
- The pop-up no longer gets wider than its window when a shorter word has a long definition.

Not tested: Google's page past its check for robots, dragging a picture in from another program, pictures on cards in a real Anki, Jellyfin, YouTube, commercial EPUBs.

## 1.14.0

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.14.0)

**Pictures for words.** Give a word a picture of your own, and it shows whenever you look the word up. Press **Add a picture** in the pop-up dictionary or in a whole entry.

- Paste a copied picture. Ctrl+V works as soon as the pop-up is open.
- Search: free pictures from Wikimedia Commons show in the pop-up. Google, Bing and いらすとや open in a window inside Yokuyo, where you right-click a picture and choose "Use for" your word.
- Use this moment of the video, choose a file, or drop a picture on the pop-up.
- A click shows the picture large. Changing or removing one can be undone.
- Small beside the definition, or wide above it: Settings, Pop-up dictionary. Pictures can be turned off there.
- Anki cards get the picture too, in the field you set to "Word: your picture of it", or below the meaning. This has its own switch.

Not tested: Google's page past its check for robots, dragging a picture in from another program, pictures on cards in a real Anki, Jellyfin, YouTube.

## 1.13.2

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.13.2)

- When Watch pauses after a line, that line stays on screen. Before, the next one could already be showing. This also counts for Stop after each line.
- The word that made Watch pause is highlighted, and the keys for its status (0 to 5, I and K) work at once, without pointing at it. A word you move the mouse onto comes first.
- New: **Open the dictionary by itself**. When Watch pauses for a word, the pop-up dictionary opens there. It is off until you switch it on, under "Pause after lines with certain words" in the eye menu or in Settings under Watching.
- The lists of lines in Watch and Practice show the status of each word. **Also in the list of lines**, in Settings under Known words, turns that off.
- Furigana by word status is now in Settings under Watching. Practice shows furigana on every word again.
- By word status, books always show the furigana they print themselves, unless you turn that off in Settings under Books.
- The pop-up no longer gets wider than its window when a shorter word has a long definition.

Not tested: YouTube, Jellyfin, commercial EPUBs and real Anki.

## 1.13.1

2026-12-29 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.13.1)

- する and いる after another word, as in シャリシャリします, 勉強する and 降っている, now show their own status. Without one they keep the color of the word before them.
- Watch pauses while you point at the subtitles or a word's pop-up, and plays on when you leave. Its switch is in the eye menu and in Settings under Watching. It is on from the start.
- Watch can pause after lines with certain words. Choose which statuses count and how many such words a line has: exactly one (i+1), up to a few, or any number. It is off until you switch it on, in the eye menu or in Settings under Watching.

Not tested: YouTube, Jellyfin, commercial EPUBs, real Anki.

## 1.13.0

2026-12-29 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.13.0)

This release holds everything since 1.10.2, including versions 1.11 and 1.12.

**Books**
- Read EPUB books, saved web pages and plain text, from top to bottom or left to right. Words show the same statuses as in your videos, and you can hear any sentence and practice it.
- Settings for font, spacing, furigana size, line length and a theme for reading, pages of a chosen number of words, phrases, sentences or paragraphs, and your own CSS.

**Watch**
- Words can light up as they are spoken, in a color you choose. Turn it on in the eye menu or in Settings, Watching. For Jellyfin videos, Yokuyo reads the video from your server a second time for this. You can turn that off, and then it guesses the timing.
- Signs and songs of .ass subtitles are drawn where the file puts them, in their own fonts and colors. Press G to switch them off.
- Save subtitles, with your changes, as an .srt file.

**Words**
- Point at a word and press a number to set its status, in books, Watch and Practice.
- Choose which word statuses have furigana, ignored words included, or decide it for a single word with J.
- Your own colors for the word statuses.
- When a word can be read in several ways, Yokuyo listens to the line and uses the reading that is said. You can also pick the reading yourself.
- Pop-up dictionary: size, font, compact view, which parts it shows, and closing by itself. The word you point at can be highlighted.
- Give a status to names and other words no dictionary has, write your own definition for any word, or ignore all words without an entry.

**Also new**
- A Help page in the app.
- The side and middle buttons of a mouse can be shortcuts.

**Fixed**
- A marked expression, such as お疲れさまでした, gets its status color as a whole, and the highlight stays whole after you mark a word.
- Everyday words written in kana open the right entry: なる is "to become", だれ is "who".
- The timeline sits further from "Practice this line", so a click no longer lands on it by accident.
- The pop-up no longer shows too low for a moment, or closes when you move quickly to another word.
- The microphone test says so when nothing arrives.
- A removed starter lesson can be added again, and many finished imports share one row.
- Smaller fixes in the library, the buttons beside a line, and tips that covered buttons.

**Not tested by us:** a real mouse's side buttons, YouTube, commercial EPUBs, real Anki, real shows and fansub releases, and a computer with a graphics card.

## 1.12.1

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.12.1)

**Fixed**, as in 1.11.2
- An expression you mark, such as お疲れさまでした, gets its status color as a whole. Before, the page kept the color of the shorter word in it.
- The highlight stays whole after you mark a word.

## 1.12.0

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.12.0)

**New in Watch**
- Words can light up as they are spoken, like in Practice. Turn it on in the eye menu or in Settings, Watching. For Jellyfin videos, Yokuyo reads the video from your server a second time for this; you can turn that off, and then it guesses the timing.
- Signs and songs of .ass subtitles are drawn where the file puts them, in their own fonts and colors. Dialogue stays in Yokuyo's style, so you can still point at words. Press G to switch it off, or choose only signs in Settings, Watching.
- Letting words light up also gives Jellyfin videos the right reading of words that can be read in several ways, without practicing them first.

Not tested by us: real shows and fansub releases, YouTube, and a computer with a graphics card.

## 1.11.2

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.11.2)

**Fixed**
- An expression you mark, such as お疲れさまでした, gets its status color as a whole. Before, the page kept the color of the shorter word in it.
- The highlight stays whole after you mark a word.

## 1.11.1

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.11.1)

**New**
- When a word can be read in several ways, Yokuyo listens to the line and uses the reading that is said. You can also pick the reading yourself.
- Your own colors for the word statuses.
- Books: pages of a chosen number of words, phrases, sentences or paragraphs, your own CSS, and settings for font, spacing, furigana size, line length and a theme for reading.
- Pop-up dictionary: size, font, compact view, which parts it shows, and closing by itself. The word you point at can be highlighted.
- Give a status to names and other words no dictionary has, write your own definition for any word, or ignore all words without an entry.
- The side and middle buttons of a mouse can be shortcuts.
- Save subtitles, with your changes, as an .srt file.

**Fixed**
- The timeline sits further from "Practice this line", so a click no longer lands on it by accident.
- Everyday words written in kana open the right entry: なる is "to become", だれ is "who".
- The pop-up no longer shows too low for a moment, or closes when you move quickly to another word.
- The microphone test says so when nothing arrives.
- A removed starter lesson can be added again, and many finished imports share one row.
- Smaller fixes in the library, the buttons beside a line, and tips that covered buttons.

Not tested by us: a real mouse's side buttons, YouTube, Jellyfin and real Anki with this version.

## 1.11.0

2026-12-30 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.11.0)

**Books**
- Read EPUB books, saved web pages, text files and pasted text, from top to bottom or left to right. The library remembers your page.
- Words show the same statuses as in your videos, and the pop-up dictionary works in books too.
- Hear any sentence and practice it.

**Also new**
- Point at a word and press a number to set its status, in books, Watch and Practice: 0 to 5, I to ignore it, K for known.
- A Help page in the app, with answers for common problems.

Not tested: commercial EPUBs, and real Anki with cards from books.

## 1.10.2

2026-12-29 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.10.2)

- Jellyfin videos with several languages are now practiced in the language you watch them in. Before, practice could play and grade against another one, such as English. Videos you practiced before are noticed, and their sound is fetched again at the next practice.
- Settings open beside the video in Watch and Practice (gear or Ctrl+,), and the video waits where it is.

Linux x64. Make the file executable, then run it.

## 1.10.1

2026-12-28 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.10.1)

- The seven known-word statuses are now separate, and you can edit their names.
- Words can be marked with a line, a color, or both (Settings, Known words).

Also new since 1.8.0: Loop practice, Watch with a pop-up dictionary, Jellyfin, asbplayer, better Anki cards, 21 themes and editable shortcuts. See the notes of 1.9.0 and 1.10.0.

Not tested yet: real YouTube videos, a real Jellyfin server, real Anki, and a word list exported by asbplayer.

Linux x64. Make the file executable, then run it.

## 1.10.0

2026-12-29 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.10.0)

New since 1.8.0, including what came in 1.9.0:

- **Loop**: repeat a line, or the words you picked, and see your pitch over the original as you speak. The **Loops** page plays many lines one after another.
- **Watch**: a big picture with subtitles, plus a **pop-up dictionary** when you point at a word.
- **Jellyfin**: sign in to your own server and practice from its videos.
- **asbplayer**: practice lines from videos in your browser.
- **Anki cards**: check a card before it is added, take it back, and keep making cards while Anki is closed. Yokuyo can also show how well you know each word.
- **Subtitles**: split, join and correct lines, and let Whisper use your graphics card.
- **Review without the graph**, and one word in different sentences.
- **21 themes**, shortcuts you can change, and switches for the parts you don't use.
- Uses less memory when resting.

Not tested yet: real YouTube videos, a real Jellyfin server, and real Anki.

Linux x64. Make the file executable, then run it.

## 1.9.0

2026-12-29 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.9.0)

- **Loop**: repeat a line, or the words you picked, and see your pitch over the original as you speak.
- **Before and after**: compare a take from before the loop with one from after it.
- Split, join and correct subtitle lines.
- Whisper can use your graphics card, start by itself after a download, and cut lines into natural phrases.
- 21 themes.

Linux x64. Make the file executable, then run it.

## 1.8.0

2026-12-28 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.8.0)

New since 1.6.0 (this release also covers 1.7.0):

- **Your own dictionaries**: add any dictionary made for Yomitan or Yomichan in Settings > Dictionaries, including Japanese-Japanese ones. None are included.
- **Dictionary** with meanings and pitch accents. Look up words from the subtitles and save them for the daily review.
- **Accent check**: an estimate of whether a speaker uses the Tokyo accent.
- **Sounds**: practise single sounds, with IPA and mouth pictures.
- **By ear**: practise with the text hidden.
- **Pitch pairs**: say them, and get the accent of single words judged.
- A tidier look, undo for deleted takes, and fixes to grading.


Linux x64. Make the file executable, then run it.

## 1.7.0

2026-12-29 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.7.0)

- **Dictionary** with meanings and pitch accents. Look up words from the subtitles and save them for the daily review.
- **Accent check**: an estimate of whether a speaker uses the Tokyo accent.
- **Sounds**: practice single sounds, with IPA and mouth pictures.
- **By ear**: practice with the text hidden.
- **Pitch pairs**: say them, and get the accent of single words judged.
- A tidier look, undo for deleted takes, and fixes to grading.

Linux x64. Make the file executable, then run it.

## 1.6.0

2026-12-28 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.6.0)

New since 1.4.1:

- **Emulate this voice** (V): also compare your pitch height, range and pace with the speaker's. Off by default.
- **Speakers**: follow one person across several recordings.
- **Daily review** of the words you scored lowest on, and **Habits** that show patterns in your takes.
- **Corrected** (C): hear your own voice with the original's pitch.
- **Long or short?**: drills for pairs such as おばさん and おばあさん.
- **Live marks** in Speak along, and a **metronome** (T).
- The four pitch patterns now have names and colours.


Linux x64. Make the file executable, then run it.

## 1.5.0

2026-12-29 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.5.0)

- **Daily review** of the words you scored lowest on.
- **Habits**: patterns in your takes of the last seven days.
- **Corrected** (C): hear your own voice with the original's pitch.
- **Then and now**: your first take of a line next to this one.
- **Long or short?**: drills for pairs such as おばさん and おばあさん.

Linux x64. Make the file executable, then run it.

## 1.4.3

2026-12-29 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.4.3)

- **Live marks** in Speak along: each kana shows right away whether you were on pitch, too high or too low.
- **Metronome** (T), on each kana of the original or as a steady beat.

Linux x64. Make the file executable, then run it.

## 1.4.2

2026-12-29 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.4.2)

The four pitch patterns now have names and colors: 平板 heiban, 頭高 atamadaka, 中高 nakadaka and 尾高 odaka.

Linux x64. Make the file executable, then run it.

## 1.4.1

2026-12-27 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.4.1)

- Short, soft and whispered sounds are now detected and graded.
- The live pitch line starts at the beginning of each sound.
- Speaking slightly early no longer cuts off the first sound.
- With the countdown on, the line starts as soon as the countdown ends.


Linux x64. Make the file executable, then run it.

## 1.4.0

2026-12-27 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.4.0)

Adds pitch accent lessons and "Say anything".

Linux x64. Make the file executable, then run it.

## 1.3.0

2026-12-27 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.3.0)

Adds optional Whisper subtitles, word timing and a "Heard" check beside the score. The Whisper program needs glibc 2.38 or newer.

Linux x64. Make the file executable, then run it.

## 1.2.0

2026-12-27 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.2.0)

Fixes grading and adds a word graph, word practice and volume control.

Linux x64. Make the file executable, then run it.

## 1.1.0

2026-12-27 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.1.0)

Adds a countdown before recording in Listen, then repeat.

Linux x64. Make the file executable, then run it.

## 1.0.0

2026-12-27 · [Download](https://github.com/NovaKing001/yokuyo/releases/tag/v1.0.0)

First version: YouTube and local media, pitch graph, voice grading.

Linux x64. Make the file executable, then run it.
