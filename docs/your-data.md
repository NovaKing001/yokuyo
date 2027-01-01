# Your data

## Where things are

Everything Yokuyo saves is in one folder:

| System | Folder |
|---|---|
| Windows | `%APPDATA%\Yokuyo`. Paste this into the address bar of File Explorer |
| Mac | `~/Library/Application Support/Yokuyo`. In Finder, press Shift+Command+G and paste it |
| Linux | `~/.config/Yokuyo` |

The commands on this page are for Linux. On Windows and Mac, copy, move or rename the folder itself.

| Folder or file | What is in it |
|---|---|
| `settings.json` | Your settings and shortcuts |
| `library`, `library.json` | Downloaded videos, subtitles and the sound used for practice |
| `books` | Books you added, with your place and bookmarks |
| `takes` | Your recordings and grades |
| `review.jsonl`, `looped.jsonl`, `lessons.jsonl`, `word-tries.jsonl` | Review, loops, lessons and words tried in sentences |
| `speakers.json`, `playlist.json` | Speakers you follow, and the lines in Loops |
| `known` | Words you marked, words you linked to a parent word in 1.16, and the ones from your lists, asbplayer and Anki |
| `pictures` | The pictures you gave to words |
| `anki-waiting` | Cards that wait for Anki |
| `dictionaries` | Dictionaries you added, and the definitions you wrote in `my-definitions.json` |
| `models` | Whisper models |
| `voice` | The synthetic voice |
| `bin` | yt-dlp |
| `jellyfin.json` | The sign-in to your Jellyfin server |
| `jimaku.json` | Your API key for Jimaku |

Files you opened from your own folders stay where they are. Yokuyo never changes or deletes them.

## Make a backup

Close Yokuyo first. This leaves out what can be downloaded again, the Jellyfin sign-in and the Jimaku key:

```sh
tar czf ~/yokuyo-backup.tar.gz -C ~/.config --exclude=Yokuyo/models --exclude=Yokuyo/voice --exclude=Yokuyo/bin --exclude=Yokuyo/jellyfin.json --exclude=Yokuyo/jimaku.json Yokuyo
```

To restore it, or to move to another computer, close Yokuyo there and run:

```sh
tar xzf ~/yokuyo-backup.tar.gz -C ~/.config
```

This replaces what is in Yokuyo there. Videos from your own folders have to be copied too. If they end up in another place, press **Find it again** in the library.

## Free up disk space

This shows what takes the most room:

```sh
du -sh ~/.config/Yokuyo/* | sort -h
```

- **Videos**: remove them in the library with the trash can. A downloaded video is deleted together with your recordings of it. The grades stay.
- **Whisper models**: Medium is 1.6 GB, the others about 0.5 GB each. Remove the ones you don't use in **Settings, Whisper**.
- **Recordings**: turn off **Keep my recordings** in **Settings, Practice**. Grades are kept either way.
- **Dictionaries**: remove them in **Settings, Dictionaries**.

## Memory

The dictionary and the pitch model take a few hundred MB. Yokuyo loads them when something needs them and gives the memory back about two minutes after they were last used. The next look-up or practice then takes about two seconds longer to start. **Free memory when resting** in **Settings, Memory** turns this off.

To use less, turn off what you don't need in **Settings, Parts of Yokuyo**, choose the Small Whisper model, and use Watch instead of Practice when you only want to watch.

## Privacy

Your voice stays on your computer. Grading, Whisper and the synthetic voice all run there, and Yokuyo has no account and collects nothing about you.

It goes online only for these:

| When | Where to |
|---|---|
| You look up or download a video | YouTube |
| Yokuyo looks for a new version: shortly after it starts, and then once a day. **Look for new versions** in **Settings, About and updates** turns it off | GitHub |
| You download a new version of Yokuyo | GitHub |
| You install or update yt-dlp | GitHub |
| You download a Whisper model | Hugging Face |
| You download the synthetic voice | GitHub |
| You hear or make a card of a word, with **Real recordings of words** on | JapanesePod101 and Wiktionary |
| You open a word without a picture, with **Find a picture by itself** on | いらすとや |
| You search for a picture of a word | Wikimedia Commons, and Google, Bing or いらすとや if you open them |
| You paste the address of a picture, or drop one from a browser | The site it is on |
| You look for subtitles on Jimaku, or let Yokuyo do it by itself | jimaku.cc, with the title and your key |
| You use Jellyfin | Your own server |

Anki and asbplayer are reached on your own computer. If you choose a browser under **Use my YouTube login from** in **Settings, Downloads**, yt-dlp reads that browser's cookies and downloads as you.

## Start over

Close Yokuyo, then move the folder aside. The next start is like the first one:

```sh
mv ~/.config/Yokuyo ~/.config/Yokuyo.old
```

To go back, delete the new folder and move the old one to its place again. To remove Yokuyo completely, delete this folder and the app: on Windows, uninstall it under **Windows Settings, Apps**; on a Mac, drag it from Applications to the Trash; on Linux, delete the AppImage.
