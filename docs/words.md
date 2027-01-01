# Words

## Dictionary

![The dictionary, open at 桜](images/dictionary.png)

Look up a word in kanji, kana, romaji or English, and see its Tokyo pitch pattern, how it is said and what it means. About 124,000 words are in it, and it works offline. You hear a real recording where there is one, or the [synthetic voice](lessons.md#say-anything).

In a video, pick a word in the subtitles and press W. Its entry opens, together with how the pitch moves in that very line.

**Try it in sentences** lets you say a word alone, with が, and in up to three sentences, to see whether its accent holds. In sentences the answer is often "not clear".

## Your own dictionaries

You can add any dictionary made for Yomitan or Yomichan, such as Japanese ones that explain words in Japanese. Press **Add a dictionary** in **Settings, Dictionaries** and choose the `.zip` file as it is, or drop it on the window. To bring everything you have in Yomitan, see [below](#all-dictionaries-from-yomitan-at-once).

- Use several at once, and put them in the order you like. The English meanings can be turned off.
- Pitch accents in a dictionary are shown next to its name. The marks above the subtitles, the synthetic voice and the grading keep to the built-in ones.
- Dictionaries that hold only single kanji can't be used.
- Frequency dictionaries say how common a word is, which goes on [Anki cards](#anki-cards). Add yours again if you added it before Yokuyo 1.15.
- Yokuyo comes with no such dictionaries.

### All dictionaries from Yomitan at once

Open Yomitan's settings, go to **Backup** and press **Export Dictionary Collection**. That makes one `.json` file, which can take a while and be several gigabytes big. Add this file in the same way. You can go on using Yokuyo while it reads, and delete the file afterward, because Yokuyo keeps its own copy.

- Your dictionaries come in the order in which you added them to Yomitan, since the order you see there isn't in the file. With many of them, **Move to the top** helps.
- One that is in Yokuyo already stays as it is, unless the collection has a newer edition.
- **Undo** in the message at the end takes them all out again. It isn't there when one of them replaced an older edition.
- If you cancel halfway, none of them is added.

## Real recordings

Turn on **Real recordings of words** in **Settings, Pop-up dictionary**, and **Hear it** plays a person saying the word, from JapanesePod101 or else Wiktionary. The same sound goes on Anki cards that have `{audio}`. The synthetic voice says words that nobody recorded.

It is off at first, because Yokuyo then asks these sites for each word you want to hear. A recording is kept, so it is asked for only once.

## Your own definitions

You can write a definition yourself, for a word that no dictionary has or as a note to one that has an entry already. Choose **Write your own definition** behind the three dots of the pop-up dictionary, or in a whole entry. The reading is optional.

It then works like any other entry: in the pop-up dictionary, on the Dictionary page and on Anki cards. The same button changes or removes it. In **Settings, Dictionaries**, **Your definitions** can be moved, turned off, or removed all at once.

## Pictures

A word can have a picture of your own, which then shows whenever you look it up. Choose **Add a picture** behind the three dots of the pop-up dictionary, or in a whole entry, and take one from:

- **The clipboard.** Copy a picture anywhere. Ctrl+V works while the pop-up is open, without opening the menu.
- **A search.** Free pictures from Wikimedia Commons show right there. **Google**, **Bing** and **いらすとや** open in a window inside Yokuyo: right-click a picture and choose **Use for** your word. To always search with another word after it, such as 傘 **イラスト**, type it in the field beside the sites or in Settings. It counts for Google and Bing.
- **The video**, as it is at that moment.
- **A file**, or a picture you drop on the pop-up.
- **A dictionary.** Some have pictures in their definitions. **Use this picture** beside one makes it the picture of the word, so it can go on Anki cards too.

A click on the picture shows it large. The same button changes or removes it, and **Undo** brings back the one before.

**Find a picture by itself**, in **Settings, Pop-up dictionary**, gives a drawing from いらすとや to words that have no picture from you or in your dictionaries. It only takes one with the word in its title, so many words get none. If it doesn't fit, choose **Change the picture** and **Not this picture, and no other by itself**. It is off at first, because Yokuyo then asks the site for each word you open.

In **Settings, Pop-up dictionary** you can choose a small or a wide picture, or turn pictures off. Your pictures are kept while they are off. On [Anki cards](#anki-cards) the picture goes in the field that has `{word-picture}`. If there is none, it goes below the meaning.

> Wikimedia Commons is busy right now.

Wikimedia allows only a few searches in a short time. Wait a minute, or use one of the other sites.

> This site doesn’t hand out the picture.

Right-click the picture again, choose **Copy the picture**, close the window and paste it with Ctrl+V.

If Google asks whether you are a robot, answer it once in that window. It is remembered.

## Review

Under **Practice** at the top, **Review** brings back the words you scored lowest on as cards, at most five new ones a day. You hear the word in its own line and say it. If it goes well (80 or more), it comes back after 1, 3, 7, 16 and 35 days, and then counts as learned. Under 65 it starts over. Only the first try of a day counts.

**Save to review** in the dictionary adds a word yourself. These come on top of the five.

**Lines you looped** three times or more come up on the same page the next day, then after 3, 7, 16 and 35 days. You say them from memory, with no sound and no graph. To turn this off, use **Check me the next day** in **Settings, Loops**.

## Known words

Turn on **Show how well I know each word** in **Settings, Known words** to mark the words of subtitles and [books](reading.md) by how well you know them: with a line under the word, a colored word, or both. The lists of lines beside the video show it too; **Also in the list of lines** turns that off. The mark is always the status of the word that the pop-up dictionary opens there. Endings and particles never make a new word: 自分で shows the status of 自分. An expression of several words, such as 思いのまま, shows the status of each word in it until you give it one of its own.

| Key | Level | When a word gets there by itself |
|---|---|---|
| 0 | Not seen | It is not marked anywhere and on none of your cards |
| 1 | New | A new card in Anki |
| 2 | Learning | Still in the learning steps in Anki |
| 3 | Familiar | Comes back within 10 days in Anki |
| 4 | Comfortable | Comes back after 11 to 20 days in Anki |
| 5 | Known | Comes back after 21 days or more in Anki |
| I | Ignored | Never by itself. For names and the like |

You can rename every level and give it a color of your own, under **What they mean, your own names and colors**. Where your color would be hard to read, it is shown a little lighter or darker to suit the theme. **Back to the usual colors** undoes it.

If a word is in several places, what you marked in Yokuyo counts first, then your own list, then asbplayer, then Anki. Statuses that come from making [many cards at once](#many-cards-at-once) can rise with Anki.

To mark a word yourself, point at it in Watch, Practice or a book and press its key. K marks it as known, or takes that back. In the pop-up dictionary you can click the numbers, which stay in view at the bottom. That also works for names and other words that no dictionary has.

**Ignore words without a dictionary entry**, in **Settings, Known words**, treats all of those as ignored at once. Nothing is saved for them, so they are back when you turn it off, add a dictionary with them, or write a definition. A status you gave a word yourself always counts first.

**Ignore cries, sighs and laughs** does the same for うわっ, はぁ, えへへ and the like. It is on from the start.

**From a list**: press **Add words** in **Settings, Known words**, then paste your words or choose a file. See [below](#words-from-a-list).

**From asbplayer**: in its settings, go to Annotation and press **Export Words**, then choose that file in **Settings, Known words**. Do the same again later to bring it up to date. asbplayer also saves words with their endings and particles, such as 自分で or されるの. As long as the list has no status for 自分 itself, 自分で counts for it. **Show them**, next to **Words with endings**, lists each of these with its word. Your list stays as it is, and the same goes for lists you add yourself and words on Anki cards.

**From Anki**: your cards are only read, never changed.

A word that the subtitles write in kana is matched to your card in kanji if nothing else could be meant: かばん shows the status of 鞄, but あめ could be 雨 or 飴, so it doesn't. The first time, this takes a few seconds.

### Words from a list

**Add words** in **Settings, Known words** takes words from nearly anywhere:

- **Pasted text**: one word per line, words with commas or spaces between them, or columns copied from a spreadsheet.
- **A text file, CSV or TSV**, such as an export from Anki. You can also drop it on the window. For an Excel file, save it as CSV first.
- **Migaku**, as described below.

Numbers, readings and meanings beside a word are no problem: `1. 食べる (たべる) to eat` is 食べる. In a table, Yokuyo finds the column with the words, and you can choose another one.

The window shows the words it found and what it left out, such as whole sentences. Choose the status they get, which is "Known" at first. If the list says how well you know each word, **As in the list** keeps that. Under **words with endings** it says which pieces count for which word, such as 自分で for 自分. Nothing is saved until you press the button at the bottom, and **Undo** takes it back.

A second list adds to the first, and changes the words that are in both. **Forget them** removes all words from lists. What you marked by hand in Yokuyo always stays.

#### From Migaku

Migaku's word statuses come along: known words become "Known", learning ones "Learning", and ignored ones "Ignored". Words that Migaku lists as unknown are left out, and so are words of other languages. Choose one of these files as it is:

- The `.json` file from **Download a Backup** in Migaku's browser extension, if your version still has that. It only knows learning and known words.
- The `.json`, `.csv` or `.txt` file from [Migaku Word Exporter](https://github.com/mh-343/migaku-word-exporter). A `.txt` has no statuses, so choose one yourself.
- The `.zip` file with word lists from [migaku-anki-exporter](https://github.com/SirOlaf/migaku-anki-exporter) or [Ultimate Migaku Exporter](https://github.com/Armand3743/Ultimate-Migaku-Exporter).

These exporters are made by other people, not by Migaku or Yokuyo.

### Forms of a word

All forms of a word share one status: 食べた, 食べない and 食べられる show the one of 食べる, and marking any of them marks 食べる.

The pop-up dictionary opens the dictionary form, and a small label below it says which form the text has: 駆け回れなかった opens 駆け回る with "potential · negative · past". You can hide the label in **Settings, Pop-up dictionary**.

Everyday speech and slang open their standard word: すげえ opens すごい, and 見てらんない opens 見る.

When the text could be more than one word, the one that fits the sentence opens first, and the others are one click away beside it: 証し opens the noun, with the verb 証す next to it.

Some dictionaries explain a potential form such as 書ける by itself. Then that entry opens, and 書く is one click away beside it. 書ける shows the status of 書く until you give it its own. Verbs with a meaning of their own, such as 見える, are always separate words.

If you turn off **One status for a word and its potential form** in **Settings, Known words**, 書ける and 書く are marked separately.

A word written in kana can mean several kanji words. When the entry is only a guess, a status you give is for the kana alone.

## Furigana

Furigana can depend on the status of a word. Choose **By word status** in **Settings, Furigana**, for Watch and for books. **Known words** has to be on for this. Then tick the statuses that get furigana, for example Ignored, if those are mostly names. The ticks count for both.

In books, furigana that the book itself prints shows whatever the status, and is used instead of Yokuyo's own reading. To let the status decide about it too, turn off **Always show what the book prints**.

Numbers, and small words that only go with others, such as the 校 in モデル校, have a tick of their own. They are never marked by themselves, so by default they have no furigana.

For a single word, open it in the pop-up dictionary, press the three dots and pick **Always** or **Never** next to Furigana, or point at it and press J. That goes before its status, in Watch and in books. If you turn furigana off altogether, no word has it. **Settings, Furigana** lists the words you chose this for.

Practice shows furigana on every word, so that you can read the line aloud. **Furigana in Practice** in **Settings, Furigana** turns it off.

## Anki cards

Any line, or any word in it, can become a card with its sentence, sound, picture, reading, meaning and pitch.

1. Install [AnkiConnect](https://ankiweb.net/shared/info/2055492159) in Anki, with the code `2055492159`, and restart Anki.
2. Turn on **Send lines to Anki** in **Settings, Anki**.
3. Press **Set it up for me** for a ready-made deck and note type, or choose your own. Yokuyo then fills in the fields by their names and by what your newest cards have in common.

Then press Shift+C in Practice, or C in Watch. Alt+C shows the card first, so you can change it. If a card with the same word exists, Yokuyo asks what to do. Cards made while Anki is closed wait and are added once it is open.

When a word already has a card, the card button in the pop-up dictionary is green with a check, and opens that card in Anki. Yokuyo asks Anki each time you open a word, so the mark is gone when you deleted the card. To make another card, press C or the three dots. **Show which words have a card**, in **Settings, Anki**, turns this off.

### What goes in each field

You can type anything in a field, also HTML, or a single letter that the design of your card looks for, such as the f that Kiku wants in IsWordAndSentenceCard. The plus beside a field adds what Yokuyo fills in. The names are those of Yomitan, so you can copy your fields from there:

| Text in the field | What ends up on the card |
| --- | --- |
| `{expression}`, `{reading}`, `{furigana-plain}` | The word and how it is read |
| `{audio}` | The word, from a [real recording](#real-recordings) if you turned them on, otherwise the synthetic voice |
| `{main-definition}` | The dictionary you highlighted text in, otherwise the first one |
| `{single-glossary-name}` | Only the dictionary with that name. The plus lists yours |
| `{glossary}` | All dictionaries you have turned on |
| `{cloze-prefix}<b>{cloze-body}</b>{cloze-suffix}` | The sentence with the word in bold |
| `{sentence-audio}`, `{screenshot}` | Sound and picture of the line |
| `{word-picture}` | The picture of the word |
| `{frequencies}` | How common the word is, in each frequency dictionary |
| `{frequency-harmonic-rank}` | The same as one number, to sort new cards by |

If nothing in a field could be filled in, the whole field stays empty. `{frequencies}` and `{frequency-harmonic-rank}` need a frequency dictionary. A word that none of them has gets 9999999 to sort by, so it comes last.

**Suggest from my cards** fills in all fields again. Your cards are only read for that, and Undo brings your own text back.

### Many cards at once

**Make Anki cards** makes cards of the words you don't know yet, from a whole video or book in one go. You find it above the list of lines in Watch, on the card that shows when a video ends, and on the page of a book. **Send lines to Anki** and **Known words** have to be on for this.

The window lists words that have no card yet, the most common first. Names, numbers, particles, ignored words and words that no dictionary has are left out. The first 20 are ticked. Choose another number at the top, up to 200, or tick and untick single words.

Two menus at the top decide which words and sentences are used:

- **Words with status** lists the words of the statuses you tick, from 0 to 4. At first that is only 0, "Not seen". If your unknown words have status 1, tick that one and untick 0. The number of words to learn in Watch and the words on the page of a book follow the same ticks.
- **Unknown words in the sentence** is **Any number** at first. With **Exactly one (i+1)**, a card only gets a sentence where its word is the only one with a ticked status. Words without such a sentence are left out. Words with statuses you didn't tick don't count as unknown.

Two menus at the bottom are for all the cards:

- **Definition and picture** chooses the dictionary: the one your fields in **Settings, Anki** ask for, all of them, or a certain one. If that one lacks a word, the next dictionary is used. The picture comes from the video, is the one of the word, or both, or there is none. A book only has pictures of words.
- **Status once the card is in Anki** gives the words a status of your choice, so that you can tell which ones have a card. Cards that wait for Anki give it once they are added. With **Rise with Anki**, the status goes up from there as you learn the card, but never down. It needs **Read from Anki** in **Settings, Known words**. A status you choose by hand later stays as it is.

Yokuyo keeps these choices for the next time.

- The arrow at the end of a row shows the sentence the card gets, with its definition and its picture. **Hear it** plays the sound, and **Another sentence** takes a different line with the same word.
- Click the sentence to watch the video from there. The window steps aside, and **Back to your cards** above the list of lines brings it back with everything you had chosen.
- **Change card** is for this card only: another dictionary, a picture from the start, the middle or the end of the line, the picture of the word, or none.
- **Mark as “Known”** gives a word that status and takes it off the list. The message that follows has an Undo.
- For a book you have begun, choose between **What I've read** and **Whole book**.

**Stop** keeps the cards that are made already. Afterwards, one **Undo** takes back all of them, and the statuses they gave; the message stays for a minute. A word that turns out to have a card is skipped. While Anki is closed, the cards wait like any others and are added once it is open.

### Text in bold

Drag over the text that matters in a definition in the pop-up dictionary, then press **Card with this in bold** or C. It is bold in every field that has that definition, and `{main-definition}` takes the dictionary you highlighted it in. **Bold what I highlight**, in **Settings, Anki**, turns this off.
