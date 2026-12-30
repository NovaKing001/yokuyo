// The pages of the GitHub wiki, in the order of its sidebar. The text itself is in docs/.
//
// from:     the file in docs/
// sections: the "## " headings that go on this page. Without it, the page gets everything in that file
//           that no other page takes, so a new section always lands somewhere.
export const GROUPS = [
  ['Start', [
    { title: 'Getting started', about: 'Install it, practice a first line, add videos and subtitles', from: 'getting-started' },
    { title: 'Troubleshooting', about: 'Problems and error messages, and what to do about them', from: 'troubleshooting' },
    { title: 'Shortcuts', about: 'All keys, for Practice, Watch and books', shortcuts: [['Practice', 'practice'], ['Watch', 'watching'], ['Books', 'reading']] },
  ]],
  ['Practice', [
    { title: 'Practice', about: 'Repeat, speak along, compare, and practice by ear', from: 'practice' },
    { title: 'Loops', about: 'One line or many, again and again', from: 'practice', sections: ['Loop'] },
    { title: 'Grades', about: 'How melody, rhythm and sound are graded', from: 'practice', sections: ['How the grade works'] },
    { title: 'Emulate a voice', about: 'Copy one speaker, and follow them across videos', from: 'practice', sections: ['Emulate a voice'] },
    { title: 'Edit lines and readings', about: 'Split, join and correct lines, and choose how a word is read', from: 'practice', sections: ['Change the lines', 'Words with several readings'] },
  ]],
  ['Watch and read', [
    { title: 'Watch', about: 'Subtitles, pauses, words that light up, signs and songs', from: 'watching' },
    { title: 'Pop-up dictionary', about: 'Look words up where they are, and make the pop-up yours', from: 'watching', sections: ['Pop-up dictionary'] },
    { title: 'Books', about: 'Read books and texts, and see which words you know', from: 'reading' },
    { title: 'Jimaku', about: 'Find Japanese subtitles for anime and dramas', from: 'watching', sections: ['Subtitles from Jimaku'] },
    { title: 'Jellyfin', about: 'Play from your own server', from: 'watching', sections: ['Jellyfin'] },
    { title: 'asbplayer', about: 'Practice lines from videos in your browser', from: 'watching', sections: ['asbplayer'] },
  ]],
  ['Words', [
    { title: 'Dictionary', about: 'Search, add your own dictionaries, write definitions', from: 'words' },
    { title: 'Known words', about: 'Mark words by how well you know them', from: 'words', sections: ['Known words'] },
    { title: 'Furigana', about: 'Choose which words show their reading', from: 'words', sections: ['Furigana'] },
    { title: 'Pictures for words', about: 'Give a word a picture', from: 'words', sections: ['Pictures'] },
    { title: 'Anki cards', about: 'Make cards from lines and words', from: 'words', sections: ['Anki cards'] },
    { title: 'Daily review', about: 'Bring back the words and lines that went badly', from: 'words', sections: ['Review'] },
  ]],
  ['Lessons and sounds', [
    { title: 'Lessons', about: 'Train your ear for pitch and length', from: 'lessons' },
    { title: 'Sounds', about: 'Where the tongue goes, sound by sound', from: 'lessons', sections: ['Sounds'] },
    { title: 'Say anything', about: 'Type a sentence, hear it and practice it', from: 'lessons', sections: ['Say anything'] },
  ]],
  ['About Yokuyo', [
    { title: 'Your data', about: 'Files, backups, disk space, memory and privacy', from: 'your-data' },
    { title: 'Release notes', about: 'What changed in each version', releases: true },
  ]],
]
