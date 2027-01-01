# Getting started

## Install

Yokuyo runs on 64-bit Linux with an Intel or AMD processor.

1. Get the newest `.AppImage` file from [Releases](https://github.com/NovaKing001/yokuyo/releases/latest). No account is needed.
2. Make it executable and start it:

```sh
cd ~/Downloads
chmod +x Yokuyo-*.AppImage
./Yokuyo-*-linux-x86_64.AppImage
```

After the first time you can also double-click it. If nothing happens, see [Yokuyo doesn't start](troubleshooting.md#yokuyo-doesnt-start).

There is no ready-made Windows or Mac version yet.

## Update

When there is a new version, **Update** appears at the top right. It shows what is new, downloads it and restarts Yokuyo. **Skip this version** hides the button until the next one. Your library, recordings and settings are kept in a folder of their own, so they are still there.

- If the name of your file has a version in it, such as `Yokuyo-1.17.0-linux-x86_64.AppImage`, the new version is saved beside it. Start the new file from then on, and delete the old one when you like.
- If you rename the file to `Yokuyo.AppImage`, updates replace it. A shortcut in your app menu then always starts the newest version.

Yokuyo asks GitHub for new versions once a day. **Settings, Updates** turns that off and has **Check now**. Versions before 1.17 don't look for updates: download the newer `.AppImage` and use it in place of the old one.

## The welcome page

The first time you open Yokuyo, a few short steps set it up for you:

1. **What do you want to do?** Pick **Watch videos**, **Read books**, **Practice speaking**, or several of them. The pages that belong to the rest are turned off, so the menu stays short.
2. **Pick a look.** Choose a theme. **Show all 21 themes** has the others.
3. **Bring what you already use.** Connect [Jellyfin](watching.md#jellyfin) and [Anki](words.md#anki-cards), add [your own dictionaries](words.md#your-own-dictionaries), or bring the [words you marked in asbplayer](words.md#known-words). Leave out what you don't have.
4. **Say something.** This step comes only with **Practice speaking**. Your voice is drawn as a line. If the line doesn't move, Yokuyo tells you after a few seconds whether any sound arrives. If none does, choose another microphone.
5. **You're ready.** Add a video or a book, or start with your first line.

**Skip setup** on the first step leaves everything on.

Nothing here is final. **Settings, Parts of Yokuyo** turns each page on or off, and **Open the welcome page** there brings these steps back. Turning something off deletes nothing.

## Your first line

1. **Put on headphones.** When you speak along, the microphone should hear only you.
2. **Start with "First lines"**, eight short sentences that come with Yokuyo. If you removed it, **Add the starter lesson** brings it back when your library is empty.
3. Press **Space** to hear the line and **R** to practice it. Your pitch is drawn over the original, and you get a grade.

Press **?** while you practice for a list of all shortcuts.

## Measure the delay once

If you use Bluetooth, or Speak along always says that you are late, press **Measure the delay** in **Settings, Microphone**, or **Measure** on the welcome page. Yokuyo plays a few clicks and times when the microphone hears them. Hold one side of your headphones to the microphone while it does that, or use speakers.

## Add something to practice

- **YouTube**: paste a link in the library, choose the quality and subtitles, and press Download. The first download also fetches yt-dlp, the program that does the downloading.
- **Your own files**: press **Open files** or **Browse a folder**, or drop files on the window. They are played from where they are and never changed.
- **Jellyfin** and **asbplayer**: see [Watching](watching.md).
- **A sentence you type**: see [Say anything](lessons.md#say-anything).

Only download videos you have the right to use.

## Get subtitles

Yokuyo needs lines to practice, and the text makes grading better. In order of how well they usually work:

1. **Japanese subtitles written by a person**, from YouTube or from a `.srt`, `.vtt`, `.ass` or `.ssa` file. A file with the same name as the video, in the same folder, is found by itself. Otherwise open the video and drop the file on the window.
2. **Whisper**, which listens and writes them on your own computer. Download a model in **Settings, Whisper** first. It makes mistakes, mostly with names and over music.
3. **Automatic subtitles from YouTube.** Their lines often break in odd places; **Cut into natural phrases** under Subtitles helps.
4. **Find phrases by pauses**, under Subtitles. This gives you lines without any text.
