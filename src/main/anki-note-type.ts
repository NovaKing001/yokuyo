/** The note type that Yokuyo makes for people who have none for Japanese yet. */
export const OWN_DECK = 'Yokuyo'
export const OWN_TYPE = 'Yokuyo'
export const OWN_FIELDS = ['Word', 'Word Reading', 'Word Furigana', 'Word Meaning', 'Pitch Position', 'Pitch Category', 'Sentence', 'Sentence Furigana', 'Sentence Audio', 'Picture', 'Translation', 'Source', 'IsSentenceCard']

const FRONT = `<div class="front" lang="ja">
{{^IsSentenceCard}}<div class="word">{{Word}}</div>{{/IsSentenceCard}}
<div class="sentence">{{Sentence}}</div>
</div>`
const BACK = `<div class="back" lang="ja">
{{^IsSentenceCard}}
<div class="word">{{#Word Furigana}}{{furigana:Word Furigana}}{{/Word Furigana}}{{^Word Furigana}}{{Word}}{{/Word Furigana}}</div>
<div class="pitch">{{Word Reading}} {{#Pitch Position}}<span>[{{Pitch Position}}]</span>{{/Pitch Position}} {{Pitch Category}}</div>
<div class="meaning">{{Word Meaning}}</div>
{{/IsSentenceCard}}
<div class="sentence">{{#Sentence Furigana}}{{furigana:Sentence Furigana}}{{/Sentence Furigana}}{{^Sentence Furigana}}{{Sentence}}{{/Sentence Furigana}}</div>
<div class="translation">{{Translation}}</div>
<div class="audio">{{Sentence Audio}}</div>
<div class="picture">{{Picture}}</div>
<div class="source">{{Source}}</div>
</div>`
const CSS = `.card { font-family: "Zen Maru Gothic", "Noto Sans CJK JP", "Hiragino Maru Gothic ProN", sans-serif; font-size: 20px; line-height: 1.6; text-align: center; color: #17312e; background: #eef3ee; }
.front, .back { max-width: 36em; margin: 0 auto; }
.word { font-size: 2.6em; font-weight: 700; line-height: 1.5; }
.sentence { font-size: 1.4em; margin: 0.5em 0; }
.sentence b { color: #bd2459; }
.meaning { text-align: left; margin: 0.6em auto; width: fit-content; max-width: 100%; }
.pitch, .translation, .source { color: #49645d; }
.source { font-size: 0.75em; }
.picture img { max-width: 100%; max-height: 50vh; border-radius: 10px; }
.nightMode.card { color: #f1f4ec; background: #16302f; }
.nightMode .sentence b { color: #f9a3b7; }
.nightMode .pitch, .nightMode .translation, .nightMode .source { color: #a9c2b8; }
`
export const ownNoteType = { modelName: OWN_TYPE, inOrderFields: OWN_FIELDS, css: CSS, isCloze: false, cardTemplates: [{ Name: 'Card 1', Front: FRONT, Back: BACK }] }
