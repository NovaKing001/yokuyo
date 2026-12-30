# Reading

Read Japanese books and texts in Yokuyo, and look up, hear and practice what is in them. Press **Books** at the top. If you don't need it, turn it off in **Settings, Parts of Yokuyo**.

## Add a book

Press **Add a book**, or drop files on the window.

- **EPUB**: books without copy protection. Books made of pictures only, such as manga, don't work.
- **HTML**: a web page you saved. Yokuyo takes the main text of it. Pictures of saved pages are left out.
- **Text**: also the ones from Aozora Bunko, with their furigana, headings and dots.
- **Paste text**: anything you copied. Furigana can be written as 漢字《かんじ》.

If Yokuyo isn't sure that it read a file well, it shows you the beginning first. Nothing in a book is loaded from the internet.

## Read

Text runs from top to bottom or from left to right, in pages or as one long scroll. Move the pointer to the top edge for the contents, bookmarks, search and how the text looks. The same choices are in **Settings, Books**. Yokuyo remembers where you were.

Furigana can show as the book prints it, on every word, by [word status](words.md#furigana), only when you point at a word, or never. Click a picture to see it larger.

Point at a word to open the pop-up dictionary, with its meaning, its pitch and its status. The button with the sound wave lets the [synthetic voice](lessons.md#say-anything) say the sentence, with the readings of the book. The microphone opens it in Practice, and Esc brings you back to the page.

### How much a page holds

A page is as full as the window allows, or it holds a number of words, phrases, sentences or paragraphs that you choose. Pick it in **Settings, Books** under "A page holds", or with the letters button at the top of the book.

- **Words** are counted like the word statuses: endings go with their word, and particles don't count. With "End pages with a sentence" a page may hold a few words more or less.
- **Phrases** end at a comma or at the end of a sentence.
- Headings stay with the text after them, and a picture gets a page of its own.
- What doesn't fit in the window goes on on the next page, so nothing is cut off.

### Fonts, colors and your own CSS

**Settings, Books** also has the font, bold letters, the space between letters and paragraphs, the size of furigana, the longest line, and a theme that is only used while you read. "Back to the usual look" undoes all of it.

If you know CSS, write your own under "Your own CSS". It changes the text of all books, and nothing else in Yokuyo. The styles that a book brings along are not used. For example:

```css
body { color: #e8dcc0; }
p { text-align: justify; }
rt { color: var(--gold); }
.rd-word:hover { background: var(--raised); }
```

`body` is the whole text, `p` a paragraph, `h2` to `h4` headings, `rt` furigana, `figure` a picture and `.rd-word` a word. If a book looks wrong afterward, press **Clear the CSS**.

## Which words you know

A book shows the same statuses as your videos. Point at a word and press 0 to 5, or I to ignore it. More about them is under [Known words](words.md#known-words).

To read without the lines and colors, press **Focused mode** at the top of the book, or G. The pop-up dictionary and the number keys work as always, and Watch and Practice keep their colors. Press it again to bring the statuses back.

Press Shift+K to mark all words on the page that have no status yet as known. You see them first and can leave some out. Ctrl+Z takes it back. Turning a page never marks anything.

The page of a book says how many of its words you know, counted as you read: a word that comes up ten times counts ten times. Particles, numbers, names and ignored words are left out. Below it are the words to learn that come up most, and you can [make Anki cards](words.md#many-cards-at-once) of them, or of all the words you met so far.

### Shortcuts

| Key | What it does |
|---|---|
| ← → | Turn the page to that side |
| ↑ ↓ | Page before, next page |
| Space | Hear the sentence |
| P | Practice the sentence |
| Shift+← Shift+→ | Open the word before or the next word |
| 0 to 5, I | Status of the word under the pointer, or ignore it |
| K | I know this word, or not anymore |
| Shift+K, Ctrl+Z | Mark the rest of the page, take it back |
| C | Anki card |
| H | Furigana on or off |
| J | Furigana of the word under the pointer: never, always, or as set |
| G | Focused mode: hide or show word statuses |
| B | Bookmark |
| V | Contents and bookmarks |
| / | Search in the book |
| F | Full screen |
| Ctrl+, | Settings, without leaving the book |

All of them can be changed in **Settings, Shortcuts**. The side buttons and the middle button of a mouse can be shortcuts too.
