Any line, or any word in it, can become a card with its sentence, sound, picture, reading, meaning and pitch.

1. Install [AnkiConnect](https://ankiweb.net/shared/info/2055492159) in Anki, with the code `2055492159`, and restart Anki.
2. Turn on **Send lines to Anki** in **Settings, Anki**.
3. Press **Set it up for me** for a ready-made deck and note type, or choose your own. Yokuyo then fills in the fields by their names and by what your newest cards have in common.

Then press Shift+C in Practice, or C in Watch. Alt+C shows the card first, so you can change it. If a card with the same word exists, Yokuyo asks what to do. Cards made while Anki is closed wait and are added once it is open.

## What goes in each field

You can type anything in a field, also HTML, or a single letter that the design of your card looks for, such as the f that Kiku wants in IsWordAndSentenceCard. The plus beside a field adds what Yokuyo fills in. The names are those of Yomitan, so you can copy your fields from there:

| Text in the field | What ends up on the card |
| --- | --- |
| `{expression}`, `{reading}`, `{furigana-plain}` | The word and how it is read |
| `{audio}` | The word, said by the synthetic voice |
| `{main-definition}` | The dictionary you highlighted text in, otherwise the first one |
| `{single-glossary-name}` | Only the dictionary with that name. The plus lists yours |
| `{glossary}` | All dictionaries you have turned on |
| `{cloze-prefix}<b>{cloze-body}</b>{cloze-suffix}` | The sentence with the word in bold |
| `{sentence-audio}`, `{screenshot}` | Sound and picture of the line |
| `{word-picture}` | Your picture of the word |
| `{frequencies}` | How common the word is, in each frequency dictionary |
| `{frequency-harmonic-rank}` | The same as one number, to sort new cards by |

If nothing in a field could be filled in, the whole field stays empty. `{frequencies}` and `{frequency-harmonic-rank}` need a frequency dictionary. A word that none of them has gets 9999999 to sort by, so it comes last.

**Suggest from my cards** fills in all fields again. Your cards are only read for that, and Undo brings your own text back.

## Text in bold

Drag over the text that matters in a definition in the pop-up dictionary, then press **Card with this in bold** or C. It is bold in every field that has that definition, and `{main-definition}` takes the dictionary you highlighted it in. **Bold what I highlight**, in **Settings, Anki**, turns this off.
