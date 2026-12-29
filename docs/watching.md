# Watching

![Watching a video, with a word looked up in the pop-up dictionary](images/watch.png)

## Watch

Press **Watch** beside a video for a big picture with the subtitles over it. Go line by line, hear a line again, stop after each line, or skip the parts where nobody speaks. No pitch is measured while you watch, so it needs less memory than Practice.

P takes the line you just heard to Practice, and L loops it there.

When a word can be read in several ways, Yokuyo listens to the line for the right one. [Practice](practice.md#words-with-several-readings) has more, and there you can also change a reading. Videos on a Jellyfin server show the usual readings until you practice them.

### Shortcuts

| Key | What it does |
|---|---|
| Space | Play or pause |
| ← → | Previous or next line |
| A | Hear the line again |
| [ ] | Slower, faster |
| ↑ ↓, M | Volume, mute |
| O | Straight through, stop after each line, or skip the gaps |
| S, T | Subtitles, translation |
| , . | Subtitles a little earlier or later |
| B | The nearest line begins right now |
| V | List of lines |
| P, L | Practice or loop this line |
| C | Anki card |
| X | Add this line to the last Anki card |
| 0 to 5, I | Status of the word under the pointer, or ignore it |
| Shift (hold) | Look up the word under the pointer |
| F | Full screen |
| ? | List of shortcuts |
| Ctrl+, | Settings, without leaving the video |

## Pop-up dictionary

Point at a word, and its meaning and pitch open beside it while the video waits. It works inside definitions too, and in Practice while you hold Shift. Every dictionary you added is used.

In **Settings, Pop-up dictionary** you can make it open only with a key or a click, or keep the video running. **Close it by itself when I leave it** closes it after the time you choose, also when you clicked it. Without that, a click keeps it open until you click somewhere else.

You can also change how it looks there, and see the result as you do:

- the size of the text, and how wide and how high the window may get
- the font: Yokuyo's own, a plain one, one as in books, or any font on your computer
- **Compact**, which leaves less space between everything
- **Keep the word at the top**, while a long definition scrolls
- how much of the video shows through
- which parts are shown, such as the names of the dictionaries, the pitch, the word status and the buttons. The shortcuts of a hidden button still work.

**Highlight the word I point at**, in **Settings, Look**, marks the whole word under the pointer in books, Watch and Practice, even when the pop-up is switched off. It is the word that the number keys give a status.

## Jellyfin

Yokuyo can play from your own Jellyfin server.

1. Turn it on in **Settings, Jellyfin**.
2. Enter the address you use in the browser, such as `http://192.168.1.20:8096`, and sign in with your password or Quick Connect.
3. Press **Jellyfin** in the library.

What you watched counts on the server too. Nothing is stored on your computer until you practice a video: then its sound is fetched once. A video with several languages is played and practiced in Japanese; for those, Yokuyo has to read the whole file to get the sound, so a big film can take a while. Your password isn't kept. The sign-in is encrypted if your desktop has a password store, such as GNOME Keyring or KWallet.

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
