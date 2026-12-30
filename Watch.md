![Watching a video, with a word looked up in the pop-up dictionary](https://raw.githubusercontent.com/NovaKing001/yokuyo/main/docs/images/watch.png)

Press **Watch** beside a video for a big picture with the subtitles over it. Go line by line, hear a line again, stop after each line, or skip the parts where nobody speaks. No pitch is measured while you watch, so it needs less memory than Practice.

The video waits while you point at the subtitles or at a word's pop-up, and plays on when you leave them. To turn this off, use **Pause while I point at the subtitles** in the menu with the eye.

Watch can also pause by itself after lines with certain words. Choose **Pause for certain words** at the top, or turn on **Pause after lines with certain words** in the same menu, then choose which [word statuses](https://github.com/NovaKing001/yokuyo/wiki/Dictionary) count and how many such words a line has: exactly one (i+1), up to a few, or any number. **Skip the gaps too** jumps over the parts where nobody speaks as well. Press Space to go on. **Open the dictionary by itself**, below it, opens the pop-up dictionary at the first of these words whenever the video pauses for them. Either way that word is highlighted, and the keys for its status (0 to 5, I and K) work at once, without pointing at it.

P takes the line you just heard to Practice, and L loops it there.

When a word can be read in several ways, Yokuyo listens to the line for the right one. [Practice](https://github.com/NovaKing001/yokuyo/wiki/Edit-lines-and-readings#words-with-several-readings) has more, and there you can also change a reading. Videos on a Jellyfin server show the usual readings until you practice them or let words light up.

To see each word light up as it is spoken, turn on **Light up words as they're spoken** in the menu with the eye. Yokuyo listens to the sound for this. Where the subtitles say something else than the voice, or the sound can't be read, it spreads the words evenly over the line, so they can be early or late. For Jellyfin videos it reads the file from your server a second time while you watch; you can turn that off in **Settings, Watching**.

The words fill with a color of the theme. **Color of spoken words**, in **Settings, Look**, changes it, for Practice too.

## Signs and songs

Some `.ass` subtitles don't only hold what people say. They also put translated signs, notes and song texts into the picture, with their own place, font and colors. Watch draws those as the file has them. What people say stays in Yokuyo's look, so you can still point at the words.

Under the eye button you can choose to draw only the signs, so that songs are shown as subtitles whose words you can look up, or nothing at all. If more than one of the subtitles has signs, choose which to use under **Subtitles**. Practice leaves signs out.

The fonts come from the video file, or else from your computer. Nothing is fetched from the internet. A video with many signs needs a little more memory; without any, nothing changes.

## Shortcuts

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
| F | Full screen |
| ? | List of shortcuts |
| Ctrl+, | Settings, without leaving the video |
