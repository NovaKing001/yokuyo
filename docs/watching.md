# Watching

![Watching a video, with a word looked up in the pop-up dictionary](images/watch.png)

## Watch

Press **Watch** beside a video for a big picture with the subtitles over it. Go line by line, hear a line again, stop after each line, or skip the parts where nobody speaks. No pitch is measured while you watch, so it needs less memory than Practice.

The video waits while you point at the subtitles or at a word's pop-up, and plays on when you leave them. To turn this off, use **Pause while I point at the subtitles** in the menu with the eye.

Watch can also pause by itself after lines with certain words. Choose **Pause for certain words** in the menu that says how the video plays, at the top, then choose which [word statuses](words.md#known-words) count and how many such words a line has: exactly one (i+1), up to a few, or any number. **Known words** has to be on for this. **Skip the gaps too** jumps over the parts where nobody speaks as well. Press Space to go on. **Open the dictionary by itself**, below it, opens the pop-up dictionary at the first of these words whenever the video pauses for them. Either way that word is highlighted, and the keys for its status (0 to 5, I and K) work at once, without pointing at it.

P takes the line you just heard to Practice, and L loops it there.

When a word can be read in several ways, Yokuyo listens to the line for the right one. [Practice](practice.md#words-with-several-readings) has more, and there you can also change a reading. For this, Yokuyo gets the sound of a Jellyfin video from your server, about 30 MB for an hour. If the video has several languages, the server can't send one alone, and the whole video is read a second time. To avoid that, turn off **Listen for readings** in **Settings, Furigana**.

To see each word light up as it is spoken, turn on **Light up words as they're spoken** in the menu with the eye. Yokuyo listens to the sound for this. Where the subtitles say something else than the voice, or the sound can't be read, it spreads the words evenly over the line, so they can be early or late. For Jellyfin videos it reads the file from your server a second time while you watch; you can turn that off in **Settings, Watching**.

The words fill with a color of the theme. **Color of spoken words**, in **Settings, Look**, changes it, for Practice too.

### Words to learn

With **Known words** and Anki on, the list of lines says how many words of the video you have yet to learn and have no card for. At first those are the words without a status; you can [choose others](words.md#many-cards-at-once). **Make Anki cards** beside it lists them, and makes [many cards at once](words.md#many-cards-at-once). When the video ends, a card over it offers the same. To turn that card off, use **Offer Anki cards when a video ends** in **Settings, Watching**.

### Signs and songs

Some `.ass` subtitles don't only hold what people say. They also put translated signs, notes and song texts into the picture, with their own place, font and colors. Watch draws those as the file has them. What people say stays in Yokuyo's look, so you can still point at the words.

Under the eye button you can choose to draw only the signs, so that songs are shown as subtitles whose words you can look up, or nothing at all. Under **Subtitles**, **Signs and songs from** chooses which subtitles the signs come from. **None** hides them for this video only, and G brings them back. Practice leaves signs out.

The fonts come from the video file, or else from your computer. Nothing is fetched from the internet. A video with many signs needs a little more memory; without any, nothing changes.

### Shortcuts

| Key | What it does |
|---|---|
| Space | Play or pause |
| ← → | Previous or next line |
| A | Hear the line again |
| [ ] | Slower, faster |
| ↑ ↓, M | Volume, mute |
| O | Next way to play: straight through, each line, certain words, or skip the gaps |
| S, T | Subtitles, translation |
| G | Signs and songs in their own look, on or off |
| , . | Subtitles a little earlier or later |
| B | The nearest line begins right now |
| V | List of lines |
| P, L | Practice or loop this line |
| C | Anki card |
| X | Add this line to the last Anki card |
| 0 to 5, I | Status of the word under the pointer, or ignore it |
| Shift (hold) | Look up the word under the pointer |
| Shift+← Shift+→ | Open the word before or the next word |
| F | Full screen |
| ? | List of shortcuts |
| Ctrl+, | Settings, without leaving the video |

## Pop-up dictionary

Point at a word, and its meaning and pitch open beside it while the video waits. In Practice, hold Shift while you point. To look up a word inside the pop-up, hold Shift there too, or turn on **Look up words inside the pop-up** in **Settings, Pop-up dictionary**, and pointing at it is enough. Every dictionary you added is used.

The word is in the color of its [status](words.md#known-words), with its reading and pitch above it, and the definition starts right below. At the bottom are the statuses and the name of the dictionary. **‹** and **›** go to the next dictionary. At the top you can hear the word, make an [Anki card](words.md#anki-cards) and save it for the review. The three dots hold what is needed less often: a picture, your own definition, the whole entry and the furigana of the word.

Shift+→ opens the next word of the line and Shift+← the one before, without the mouse. Particles are passed over. In a book they go on into the next paragraph on the page.

In **Settings, Pop-up dictionary** you can make it open only with a key or a click, or keep the video running. **Close it by itself when I leave it** closes it after the time you choose, also when you clicked it. Without that, a click keeps it open until you click somewhere else.

You can also change how it looks there, and see the result as you do:

- the layout: the reading above the word, the reading under it, or every button and choice in sight, as it was before version 1.17
- **One dictionary at a time**. Without it, all of them are below each other
- the size of the text, and how wide and how high the window may get
- the font: Yokuyo's own, a plain one, one as in books, or any font on your computer
- **Compact**, which leaves less space between everything
- **Keep the word at the top**, while a long definition scrolls
- how much of the video shows through
- which parts are shown, such as the names of the dictionaries, the pitch, the word status and the buttons. The shortcuts of a hidden button still work.

**Highlight the word I point at**, in **Settings, Look**, marks the whole word under the pointer in books, Watch and Practice, even when the pop-up is turned off. It is the word that the number keys give a status.

## Jellyfin

Yokuyo can play from your own Jellyfin server.

1. Turn it on in **Settings, Jellyfin**.
2. Enter the address you use in the browser, such as `http://192.168.1.20:8096`, and sign in with your password or Quick Connect.
3. Press **Jellyfin** in the library.

What you watched counts on the server too. Nothing is stored on your computer until you practice a video: then its sound is fetched once. A video with several languages is played and practiced in Japanese; for those, Yokuyo has to read the whole file to get the sound, so a big film can take a while. Your password isn't kept. The sign-in is encrypted if your desktop has a password store, such as GNOME Keyring or KWallet.

## Subtitles from Jimaku

[Jimaku](https://jimaku.cc) collects Japanese subtitles for anime and Japanese dramas. Yokuyo can look there for the video you have open.

1. Make a free account on Jimaku and generate an API key on your account page there.
2. Paste the key in **Settings, Jimaku**. Yokuyo asks for it too when you first press the button.
3. Open **Subtitles**, in Watch or Practice, and press **Find on Jimaku**.

Yokuyo reads the title and the episode from the file name, its folders or your Jellyfin server. If it is sure, you see the files for that episode at once, the best match first. If not, choose the title from a list, or change the title and the episode at the top. The Japanese title often finds more.

It opens `.srt`, `.ass`, `.ssa`, `.vtt` and `.zip` files. Subtitles are made for one version of a video, so the lines can be early or late: in Watch, press B when a line begins.

**Get them by itself**, in **Settings, Jimaku**, does all this when you open an episode or a film from a file or Jellyfin that has no Japanese subtitles. It only adds something when the title and the episode are certain. It is off at first.

## asbplayer

If you watch in your browser with [asbplayer](https://github.com/asbplayer/asbplayer) (1.24 or newer), you can practice its lines in Yokuyo.

1. Press **asbplayer** in the library and turn on **Let asbplayer connect to Yokuyo**.
2. In asbplayer's settings, under Misc, turn on **Enable WebSocket client**, with the address `ws://127.0.0.1:8766/ws`.
3. Open a video with its subtitles loaded in asbplayer. In Chrome, click the asbplayer button at the top right of the browser once on that tab, or it isn't allowed to record sound.

The page then shows the subtitles of your video and follows along. Choose a line: asbplayer plays it once to record it, and it opens in Yokuyo. No Anki card is made. **Lines I mined** has the last lines you mined in asbplayer.

Good to know:

- The asbplayer add-on for Anki uses the same address, so only one of the two can be connected.
- Sites that protect their sound against recording can't be used.
- asbplayer's mining history has to be on. Yokuyo takes up one place in it.
- Only browser extensions on your own computer can connect, and only while this is turned on.
