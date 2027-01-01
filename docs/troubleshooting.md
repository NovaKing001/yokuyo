# Troubleshooting

Look for what you see on the screen. Error messages are marked with a line at the left. Often only the beginning of a message is given here.

Three things solve many problems: update yt-dlp in **Settings, Downloads**, check the microphone in **Settings, Microphone**, and restart Yokuyo.

## Yokuyo doesn't start

### Windows says that it protected my PC

Yokuyo isn't signed with a paid certificate, so Windows doesn't know it. Press **More info**, then **Run anyway**. Only do this with a file from [Releases](https://github.com/NovaKing001/yokuyo/releases/latest).

### My Mac says that it can't check Yokuyo

Press **Done**, open **System Settings, Privacy & Security**, scroll down and press **Open Anyway** beside Yokuyo. If Yokuyo isn't listed there, or macOS says that it is damaged, check that Yokuyo is in Applications and run this in Terminal:

```sh
xattr -dr com.apple.quarantine /Applications/Yokuyo.app
```

### Nothing happens when I open the AppImage

On Linux, start it in a terminal, so that you can read what it says:

```sh
cd ~/Downloads
chmod +x Yokuyo-*.AppImage
./Yokuyo-*-linux-x86_64.AppImage
```

If the file is somewhere else, change the first line. If it is already open, a second start only brings the open window to the front.

### It says something about FUSE

AppImages need FUSE 2, which many systems no longer install. You can start Yokuyo without it:

```sh
./Yokuyo-*-linux-x86_64.AppImage --appimage-extract-and-run
```

Or install it once:

| System | Command |
|---|---|
| Arch | `sudo pacman -S fuse2` |
| Ubuntu 24.04 or newer, Debian 13 or newer | `sudo apt install libfuse2t64` |
| Ubuntu 22.04, Debian 12 | `sudo apt install libfuse2` |
| Fedora | `sudo dnf install fuse fuse-libs` |

On Ubuntu, don't install the package called `fuse`: on 22.04 and newer it can remove parts of your desktop.

### The window is black, empty or flickers

This is usually the graphics driver. Try it without graphics acceleration:

```sh
./Yokuyo-*-linux-x86_64.AppImage --disable-gpu
```

If that helps, update your graphics driver. Whisper can still use your graphics card.

### It worked before, and now it doesn't start

> Yokuyo couldn't start

A full disk is the most common reason. If it isn't that, move your settings aside, which deletes nothing:

```sh
mv ~/.config/Yokuyo/settings.json ~/.config/Yokuyo/settings.json.old
```

On Windows and Mac, rename `settings.json` in [Yokuyo's folder](your-data.md#where-things-are) instead. If Yokuyo starts now, the settings were the problem. Your library and recordings are not in that file.

### A page says that it stopped working

> This screen stopped working

Press **Try again**, or go back to the library. If it happens again, please [report it](#reporting-a-problem) with the text under Details. If you use Custom CSS, clear it in **Settings, Custom CSS** first to see if that is the reason.

### Yokuyo can't update itself

> Yokuyo couldn't reach GitHub to look for a new version

Check your connection and press **Check now** in **Settings, About and updates** again.

> GitHub didn't say whether there is a new version

GitHub is busy or has a problem. Yokuyo asks again by itself, or press **Check now** later.

> This copy of Yokuyo can’t update itself

Only the `.AppImage` on Linux and the installed Yokuyo on Windows can. Otherwise, download the new version from [Releases](https://github.com/NovaKing001/yokuyo/releases/latest).

> Yokuyo isn't allowed to write to the folder it is in

Yokuyo saves the new version in its own folder. Move the `.AppImage` to a folder of yours, such as `~/Applications`, or download the new version from [Releases](https://github.com/NovaKing001/yokuyo/releases/latest).

**The download doesn't match its checksum.** Something changed the file on the way, so Yokuyo threw it away. Try again. If it keeps happening, download it from [Releases](https://github.com/NovaKing001/yokuyo/releases/latest).

**The old version starts again.** The new one is a file of its own beside it. See [Update](getting-started.md#update).

## Microphone

### The microphone is not found or blocked

> The microphone is blocked

> No microphone found

> Another app is holding the microphone

> The microphone could not be opened

1. Open your system's sound settings and check that the microphone is there, is not muted, and moves when you speak.
2. In **Settings, Microphone**, choose it under Input and press **Test the microphone**.
3. Close other apps that may use it, such as Discord or a recorder.

4. On Windows, open **Windows Settings, Privacy & security, Microphone**, and turn on **Let desktop apps access your microphone**.
5. On a Mac, open **System Settings, Privacy & Security, Microphone**, turn Yokuyo on and restart it.

On Linux, these commands show your microphones, marked with "Sources", and set the level of the one in use to 100% (on systems with PipeWire):

```sh
wpctl status
wpctl set-mute @DEFAULT_AUDIO_SOURCE@ 0
wpctl set-volume @DEFAULT_AUDIO_SOURCE@ 100%
```

### The microphone stays silent

> Nothing is arriving from this microphone

The test in **Settings, Microphone** says this when it hears nothing for eight seconds. The microphone is usually muted, on the device itself or in the system, or another one is chosen.

> Sound arrives, but no voice yet

The microphone works, but Yokuyo finds no pitch in what it hears. Come closer and hold a long "aaa". Music or a fan in the room can cover a quiet voice.

### The microphone stops in the middle

> The microphone stopped sending sound

It was unplugged, or a wireless one lost its connection or went to sleep. Plug it in again and start the line once more. Yokuyo uses the system's default microphone when the one you chose is gone.

### Too quiet, or no voice heard

> Too quiet to grade

> No voice heard

Watch the level bar while you speak. If it doesn't move, choose another microphone in **Settings, Microphone**. If it moves only a little, raise the input level in your system's sound settings or move closer. Start speaking when "Speak now" appears.

### The recording is distorted

> The recording is distorted

The level is too high. Lower it in your system's sound settings, or move back a little.

### Only the original was recorded

> Only the original was recorded

The microphone heard your speakers and not you. Use headphones, or turn the original down.

### Bluetooth sounds bad or late

Many Bluetooth headsets switch to a low quality as soon as their microphone is used. Use the headset for listening only, and choose another microphone, such as the one in your laptop, in **Settings, Microphone**. Then press **Measure the delay** there.

> The microphone did not hear the clicks

While the delay is measured, the microphone has to hear your headphones. Hold one side of them right to it, and turn the volume up.

## Grades and the pitch graph

### Grades seem too low

- **Speak along always says I'm late or early**: measure the delay in **Settings, Microphone**.
- **The original's curve jumps around**: loud music or several people talking at once confuse it. Try another line or video.
- **The lines start too early or too late**: see [Lines and sound don't fit](#lines-and-sound-dont-fit).
- **Everything is graded too strictly**: move How strict in **Settings, Grading**. "Relaxed" suits fast speech and new lines.
- **Song mode is on**: it compares actual notes. For speech, turn it off in **Settings, Grading**.
- **Emulate is on**: it also counts the height and pace of your voice. Turn it off with V.

A deep or high voice costs nothing: normally only the shape of the melody counts. See [How the grade works](practice.md#how-the-grade-works).

### Grades seem too high

A very different sentence can sometimes still score well if its melody fits, and a wrong accent on a single word often scores 70 or more. When you practice one word, read the line about its accent rather than the number. **Settings, Whisper** has a switch that shows what Whisper heard in your takes.

### Nothing to compare with

> Nothing to compare with

> No voice was found in this line of the original

The original is whispered, covered by music, or the line has no speech in it. Pick a longer part, or another line. If it happens on every line, the subtitles probably don't fit the sound.

### Parts of my curve are missing

There is no pitch where a sound has no voice in it, such as す at the end of です, or か and し in between. That is normal, also for native speakers. If more is missing, your microphone is probably too quiet.

## YouTube

### A download fails

> The site refused the download

> No playable version of this video was offered

> The download didn't work

YouTube changes often, and yt-dlp has to catch up. Press **Update** next to yt-dlp in **Settings, Downloads** and try again. If it still fails, wait a day or two and update again. **Details** under the failed download shows what yt-dlp said.

### YouTube wants me to sign in

> YouTube is asking for a sign-in

> This video is age-restricted

> This video is for paying members only

For "asking for a sign-in", first wait a few minutes and try again. If it stays, or for the other two, choose your browser under **Use my YouTube login from** in **Settings, Downloads**. You have to be signed in to YouTube in that browser. YouTube can then tie the downloads to your account, so turn it off when you don't need it.

> Yokuyo couldn't read cookies from the browser

Close that browser completely and try again, or choose another one. Firefox usually gives the least trouble, because Chrome and similar browsers lock their cookies with the password store of your system.

### YouTube says there were too many requests

> YouTube is limiting requests from your connection

Wait an hour or so. Downloading many videos in a row or using a VPN makes this more likely.

### This video can't be downloaded

> This video isn't available

> This video is private

> This video is copy-protected

Yokuyo can't change these. Open the link in your browser to check that the video still plays there.

> This is live right now

> This video hasn't started yet

Try again after the stream has ended.

### yt-dlp is missing or can't be started

> yt-dlp can't be started

> Yokuyo couldn't reach GitHub to download yt-dlp

Yokuyo fetches yt-dlp from GitHub. Check your connection, then press **Install** or **Update** in **Settings, Downloads**. You can also install it yourself, for example with `sudo pacman -S yt-dlp` on Arch, and pick it there with **Choose another**.

## Files

### A file can't be opened

> This doesn't look like a video or audio file, or it is damaged

> There is no sound in this file

> ffmpeg couldn't convert this file

Check that the file plays in another player, such as VLC. Copy-protected files, such as DVDs or videos saved by a streaming app, can't be used.

> Yokuyo isn't allowed to read this file

Give yourself permission to read it. On a Mac, that is under **System Settings, Privacy & Security, Files & Folders**. On Linux, use your own path here:

```sh
chmod u+r "/path/to/the video.mkv"
```

### A book can't be added

> This book is copy-protected, so only the program of the shop can open it

Yokuyo can't open books with copy protection. Look for a shop that sells the book without it, or read one from Aozora Bunko, where old books are free.

> This book is made of pictures only

Manga and scanned books have no text that could be looked up.

> This EPUB file is damaged

Download it again. If it opens in other programs, please [report it](#reporting-a-problem).

**The text of a book is full of strange letters.** Remove the book, add the file again, and choose another way to read the letters if Yokuyo asks.

### A video is in the library but its file is gone

> The original file can't be found

> The file of this video has moved or was deleted

Press **Find it again** beside it and choose the file. Your takes and subtitles stay. If it is on an external drive, plug that in first.

> This is another recording

The file you chose has a different length from the one that is missing. Add it as a new file instead.

### The disk is full

> The disk is full

See [Free up disk space](your-data.md#free-up-disk-space).

## Subtitles

### Lines and sound don't fit

- **All lines are off by the same amount**: open **Subtitles** and change **Timing**. In Watch, press , or . or press B at the moment a line begins.
- **They fit at first and drift apart later**: the subtitles were made for another version of the video. Look for others, or let Whisper write them.
- **One line is off**: press E on that line and change its times.
- **Lines are too long or cut in odd places**: press X to split a line yourself, or use **Cut into natural phrases** under Subtitles.

### A subtitle file is refused

> isn't a subtitle file Yokuyo can read

Yokuyo reads `.srt`, `.vtt`, `.ass` and `.ssa`. Subtitles made of pictures, as on DVDs and Blu-rays, have no text in them; let Whisper write them.

> To add subtitles, open the video first

Open the video, then drop the subtitle file on the window.

### Jimaku finds nothing, or the wrong title

> Jimaku has nothing by this name

- Type the Japanese title, or only its first words, and leave out signs such as ! and :.
- Look at the episode number. Some files count on from the season before. The button **Show all**, with the number of files, shows everything for that title.
- Not everything is there. Whisper can write subtitles instead.

### Jimaku refuses the key or asks to wait

> Jimaku doesn't accept your API key

Copy the key again from [your account page](https://jimaku.cc/account). If you generated a new key there, the old one may no longer work. Remove the old one in **Settings, Jimaku** and paste the new one.

> Jimaku only takes a few questions a minute

Wait as long as it says, then search again. The limit is Jimaku's, and counts for everybody on your internet connection.

> Jimaku can't be reached

Open [jimaku.cc](https://jimaku.cc) in a browser to see whether the site is up.

### Signs in the picture are missing or look wrong

- **There are no signs**: press G in Watch, or check that **Signs and songs from** under **Subtitles** isn't set to **None**. Look at **Signs and songs in the video** under the eye button too. Only `.ass` and `.ssa` subtitles can have them.
- **They are in another language, or a few are missing**: open **Subtitles** and change **Signs and songs from**.
- **The letters look different**: the video doesn't have the font inside it, and your computer doesn't either, so a similar one is used. Install the font and start Yokuyo again.
- **A video was moved or your Jellyfin server was off**: its signs and fonts are looked for again the next time you open it in Watch.

### No Japanese text is shown

Open **Subtitles** and check **Practice with**. If none of them is in Japanese, use Whisper or add a file.

### A word has the wrong reading

In Practice, click the word, press the kana with a small arrow in the bar below, and pick the right one. Yokuyo listens for the reading that is said, but music, noise or a very short word can hide it.

## Whisper

### Whisper is slow

A graphics card (GPU) makes it several times faster. **Settings, Whisper** says whether yours is used.

> No graphics card that Whisper can use

On Windows, install the newest driver from the maker of your card, then restart Yokuyo. Macs with Apple silicon need nothing. On Intel Macs, Whisper always uses the processor.

On Linux, install the Vulkan driver for your card, then restart Yokuyo:

| Card | Arch | Ubuntu and Debian |
|---|---|---|
| AMD | `sudo pacman -S vulkan-radeon` | `sudo apt install mesa-vulkan-drivers` |
| Intel | `sudo pacman -S vulkan-intel` | `sudo apt install mesa-vulkan-drivers` |
| NVIDIA | `sudo pacman -S nvidia-utils` | comes with the NVIDIA driver |

Without a usable card, choose the Small model. The others can take many times as long on a processor.

> couldn’t run Whisper

The memory of the graphics card was probably full. Close games and other heavy programs, then turn the graphics card switch in **Settings, Whisper** off and on again.

### Whisper doesn't work

> Whisper couldn't listen to this recording

Your computer probably ran out of memory. Close other programs or use the Small model, which needs about 0.9 GB. Medium needs about 2.1 GB.

> Whisper can’t be started

> This program can’t be started. Choose a whisper-cli program

On Linux, Whisper needs a fairly new system: glibc 2.38 or newer, as in Ubuntu 24.04, Fedora 39, Debian 13 or a current Arch. This shows yours:

```sh
ldd --version | head -n 1
```

If you chose your own program in **Settings, Whisper**, press **Use the default**.

> Whisper heard no speech in this recording

There may be only music, or the voices are very quiet.

### Whisper writes wrong words

It makes mistakes, mostly with names, slang and over music. Press E to correct a line. Large turbo writes more exactly than Small. What Whisper hears in your takes never changes your score.

### A download stops half way

> was interrupted. Try again: it goes on where it stopped

This is about models, the voice and new versions of Yokuyo. Press **Go on downloading** or **Update** again.

> doesn't match its published checksum

The file arrived damaged and was thrown away. Try again.

## Say anything and the synthetic voice

> Download the voice first

Get it once in **Settings, Synthetic voice**. It is about 109 MB.

> The voice couldn't be started

> The voice stopped unexpectedly

Remove the voice in **Settings, Synthetic voice** and download it again.

> The voice couldn't be unpacked

Make sure that there is room on the disk and that `tar` is installed.

**It reads a word wrong.** Write that word in kana. A wrong accent can be moved by hand before you practice.

## Anki

### Yokuyo can't reach Anki

> Anki isn't running

> Anki is running, but AnkiConnect isn't answering

1. Start Anki and open your profile.
2. In Anki, choose Tools, Add-ons, Get Add-ons, and enter the code `2055492159`. Restart Anki.
3. In **Settings, Anki**, press **Test the connection**. The address is normally `http://127.0.0.1:8765`.

> Anki is open but no profile is loaded

Choose your profile in Anki.

> Anki isn't answering

Anki is syncing or shows a question. Look at its window.

> Something other than AnkiConnect is answering

Another program uses that address. Check the address in **Settings, Anki** against the one in the add-on's configuration.

> AnkiConnect asks for an API key

Copy the key from the add-on's configuration in Anki into **Settings, Anki**.

If Anki runs as a Flatpak or in a container and can't be reached, try the version from [the Anki website](https://apps.ankiweb.net).

### A card isn't added

> Anki refused the card because its first field would be empty

> is set to receive anything. Check the field settings

In **Settings, Anki**, say what goes in each field. The first field of the note type has to get something. If you don't have a note type of your own, **Set it up for me** makes one.

> Anki has no deck called

> Anki has no note type called

It was renamed or deleted in Anki. Choose another one in **Settings, Anki**.

> Anki already has a note with the same first field

**When the card is in Anki already**, in **Settings, Anki**, decides what happens then.

Cards made while Anki is closed wait under Waiting for Anki, at the bottom of **Settings, Anki**. If one can't be added, the reason stands beside it.

## asbplayer

### asbplayer doesn't connect

1. In Yokuyo, press **asbplayer** in the library and turn on **Let asbplayer connect to Yokuyo**.
2. In asbplayer's settings, under Misc, turn on **Enable WebSocket client**. The address should be `ws://127.0.0.1:8766/ws`.
3. Wait ten seconds. If nothing happens, reload the page with the video.

> Another program is already using port

That is often the asbplayer add-on for Anki, which uses the same address. Only one of the two can be connected. Close the other one, or choose another port in both Yokuyo and asbplayer.

> asbplayer is connected, but it is too old

Update asbplayer to 1.24 or newer in your browser.

### No sound is recorded

> No recording came back from asbplayer

In Chrome, click the asbplayer button at the top right of the browser once on the tab with the video. Chrome only lets it record after that.

> The recording is silent

The video or the tab is muted in the browser. If it isn't, the site protects its sound against recording, as many streaming services do. That can't be changed.

> The video didn’t go to this line

Wait until the video has loaded and any ad is over, then try again.

## Jellyfin

### I can't sign in

> There is no Jellyfin server at

> Your Jellyfin server isn't answering

Use the address that you open in the browser, with the port, such as `http://192.168.1.20:8096`. Check that Jellyfin opens there on this computer.

> Jellyfin doesn’t accept this user name and password

Check both, or use Quick Connect.

> Quick Connect is turned off on this server

Sign in with your password, or let the owner of the server turn on Quick Connect.

> Jellyfin has signed Yokuyo out

Sign in again in **Settings, Jellyfin**.

### A video doesn't play or practice

> Jellyfin can’t convert this video for Yokuyo

Your account may not convert videos. The owner of the server can allow it in Jellyfin's dashboard, under the user's settings.

> Press Practice first

Whisper needs the sound of the video on your computer. Practice fetches it once.

**Words play in another language than the video.** Up to 1.10.1, practice could use the wrong sound of a video that has several. Since 1.10.2 Yokuyo notices such videos and fetches the right sound the next time you practice them. If Whisper wrote subtitles from the wrong sound, remove them and let it write them again.

Jellyfin doesn't remember the position in videos that are shorter than five minutes. That is a setting of the server.

## Dictionaries

### A dictionary can't be added

> This .zip file is damaged

> This dictionary is damaged

Download it again. Don't unpack it: Yokuyo wants the `.zip` file as it is.

> This dictionary collection is incomplete

> This dictionary collection is damaged

Export it from Yomitan again, and wait until Yomitan is done before you close its page.

> isn't a dictionary collection from Yomitan

> holds only the settings of Yomitan

A `.json` file has to come from **Export Dictionary Collection**, which is in Yomitan's settings under **Backup**. **Export Settings** beside it makes a file without dictionaries.

> has no words in it, only something like single kanji

> has no definitions, pitch accents or frequencies

Yokuyo can't use dictionaries that hold only single kanji.

> This .zip file is locked with a password

Yokuyo can't open these.

Only dictionaries made for Yomitan or Yomichan work. Files for other programs, such as EPWING or MDict, don't.

### A word isn't found

Names and new words are often missing. Add another dictionary in **Settings, Dictionaries**. In the pop-up dictionary, the subtitles may also have cut the word in two.

## Known words

> isn’t a list of words from asbplayer

In asbplayer, open the settings, go to Annotation and press **Export Words**. Then choose that file in **Settings, Known words**. You need asbplayer 1.24 or newer.

> Yokuyo can’t read spreadsheets.

Save the spreadsheet as CSV and choose that file, or copy the column with the words and paste it into the same window. More about [words from a list](words.md#words-from-a-list).

**Words from Anki are not marked.** In **Settings, Known words**, open "Where the word is on your cards" and choose the field that holds the word. A word that the subtitles write in kana isn't matched to a card in kanji.

**The colors are out of date.** Press **Read now** beside Anki, or export the words from asbplayer again.

## Something is missing

- **A page is gone from the menu**: it is turned off in **Settings, Parts of Yokuyo**. What you don't pick on the [welcome page](getting-started.md#the-welcome-page) is turned off too. Nothing saved is lost.
- **A shortcut does nothing**: look it up in **Settings, Shortcuts**. A key works for one thing per screen, and none work while you type in a text field.
- **There is no sound from the original**: it may be muted. Press M, or the up arrow.
- **The first look-up is slow**: Yokuyo gives memory back when it rests. See [Memory](your-data.md#memory).

## Reporting a problem

Press the GitHub button at the top right of Yokuyo and choose **Report a problem**, or open an [issue on GitHub](https://github.com/NovaKing001/yokuyo/issues/new/choose) yourself. **Suggest a feature** is in the same place. You need a free GitHub account. These help a lot:

- your version of Yokuyo and your system. Yokuyo fills them in when you start from there, and nothing else
- what you did, what you expected and what happened
- the exact error message, with its Details if there are any
- a screenshot

To see more about what goes wrong, start Yokuyo in a terminal and copy what it prints there. Everyone can read an issue, so take out anything private first, such as names in file paths.
