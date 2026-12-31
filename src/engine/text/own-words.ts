/** Everyday words that the word list lacks, most of them grammar, talk and slang: word (and its kana, if it has kanji), kind, accent
 *  ('-' when there is none to give), meaning. The kinds are those of meanings.txt: noun, verb, adjective, other. */
type Kind = 'n' | 'v' | 'a' | 'o'
const TEXT = `
やがる	v	-	to have the nerve to (do); rough speech that looks down on whoever does it
ちげえ	o	2	no, that’s wrong; different (rough speech for 違う)
ちげー	o	2	no, that’s wrong; different (rough speech for 違う)
ちげぇ	o	2	no, that’s wrong; different (rough speech for 違う)
しょうがない	a	4	it can’t be helped, nothing can be done; hopeless
あれ	n	0	that, that one (over there); that time, that person
いいえ	o	3	no; not at all, you’re welcome
かっこいい	a	4	cool, good-looking, stylish
という	o	-	called, named; that (says that …, the fact that …)
っていう	o	-	called, named; that (casual for という)
ていう	o	-	called, named; that (casual for という)
として	o	-	as, in the role of; for, from the standpoint of
について	o	-	about, concerning, regarding
によって	o	-	by, by means of; because of, due to; depending on
により	o	-	by, by means of; because of (formal)
による	o	-	by, due to, caused by; depending on
にとって	o	-	to, for, from the point of view of
において	o	-	in, at, on, as for (formal)
における	o	-	in, at, on (formal, before a noun)
に対して	o	-	toward, to, against; in contrast to
に対する	o	-	toward, to, against (before a noun)
に対し	o	-	toward, to, against (formal)
に関して	o	-	about, concerning, regarding (formal)
に関する	o	-	about, concerning (before a noun)
に従って	o	-	as, in proportion to; according to, following
につれ	o	-	as (one thing changes, so does another)
につれて	o	-	as (one thing changes, so does another)
にわたる	o	-	over a period or range of, spanning
を通して	o	-	through, by way of; throughout
を通じて	o	-	through, by way of; throughout
といった	o	-	such as, like
とか	o	-	things like, and so on; or something, I hear that
なんて	o	-	things like, such a thing as; how, what a …!
だけ	o	-	only, just; as much as
ほど	o	-	extent, about, as much as; the more … the more
くらい	o	-	about, approximately; to the extent that, at least
ぐらい	o	-	about, approximately; to the extent that, at least
ばかり	o	-	only, nothing but; just (did); about
ばっかり	o	-	only, nothing but; just (did)
ばっか	o	-	only, nothing but; just (did) (casual)
みたい	o	1	like, similar to; it seems that, looks like
じゃん	o	-	isn’t it?, right? (casual)
じゃあ	o	1	well then, in that case; bye
じゃ	o	-	well then; casual for では
あんた	n	2	you (casual, can be rude)
あたし	n	0	I, me (mostly said by women)
そういう	o	0	such, like that, that kind of
こういう	o	0	such, like this, this kind of
どういう	o	1	what kind of, what (meaning)
ああいう	o	0	such, like that, that kind of
そういった	o	0	such, like that
こういった	o	0	such, like this
そうした	o	0	such, like that
それで	o	0	and, and then; so, because of that
それに	o	0	besides, what’s more, moreover
それから	o	0	and then, after that; and also
それなら	o	3	if so, in that case
それでは	o	3	well then, in that case
それでも	o	3	but, even so, nevertheless
それと	o	0	and also, on top of that
そしたら	o	-	and then, if so (casual)
そうしたら	o	-	and then; if so
そうすると	o	0	in that case, then
ところで	o	3	by the way; even if
ひょっとしたら	o	-	possibly, perhaps, by some chance
もうすぐ	o	3	soon, before long
できるだけ	o	0	as much as possible
あまりに	o	-	too, excessively
まずは	o	1	first of all, for now
まさか	o	1	no way, surely not; you don’t mean …
じっと	o	0	still, without moving; patiently, fixedly
さっさと	o	1	quickly, at once, without dawdling
びっくり	o	3	being surprised, startled
ほんとに	o	0	really, truly (casual)
こんなに	o	0	so, so much, like this
そんなに	o	0	so, so much, like that
あんなに	o	0	so, so much, like that
あらゆる	o	3	all, every
いわゆる	o	3	what is called, so-called
とある	o	-	a certain
なんか	o	-	something, somehow; things like, such as
どおり	o	-	just as, in accordance with
ござる	v	2	to be, to exist (polite, in ございます)
くっつく	v	3	to stick to, to cling to; to become a couple
ふざける	v	3	to joke, to fool around; to mess with somebody
ぶつける	v	0	to hit against, to bump; to throw at; to vent
からかう	v	3	to tease, to make fun of
ありえる	v	3	to be possible, to be likely
あり得る	v	3	to be possible, to be likely	ありえる
役に立つ	v	-	to be useful, to be helpful	やくにたつ
気がつく	v	-	to notice, to realize; to come to one’s senses	きがつく
訊く	v	0	to ask, to inquire	きく
訊ける	v	0	to be able to ask	きける
済まない	o	2	sorry; thank you (casual, by men)	すまない
言うまでもない	o	-	it goes without saying, needless to say	いうまでもない
やむを得ず	o	-	unavoidably, reluctantly	やむをえず
あっという間	o	-	an instant, the blink of an eye	あっというま
あっという間に	o	-	in an instant, before you know it	あっというまに
依然として	o	-	still, as before	いぜんとして
泳ぎ方	n	-	way of swimming, how to swim	およぎかた
すいません	o	4	excuse me, sorry; thank you (casual for すみません)
すまん	o	2	sorry; thanks (casual, by men)
ありがと	o	2	thanks (casual)
ごめん	o	0	sorry (casual)
ねえ	o	1	hey, listen; right?
ねぇ	o	1	hey, listen; right?
まあ	o	1	well, I guess; oh my!
まぁ	o	1	well, I guess; oh my!
さあ	o	1	come on, now; well, who knows
さぁ	o	1	come on, now; well, who knows
よし	o	1	all right, OK, good
ふーん	o	-	hm, I see, is that so
へえ	o	-	oh, really? wow
うーん	o	-	hmm, well …
そっか	o	-	I see, oh right (casual for そうか)
そりゃ	o	-	that is, well of course (casual for それは)
そういや	o	-	come to think of it (casual)
おじいちゃん	n	2	grandpa; old man
おばあちゃん	n	2	grandma; old lady
お兄ちゃん	n	1	big brother; young man	おにいちゃん
お姉ちゃん	n	1	big sister; young woman	おねえちゃん
おっちゃん	n	-	middle-aged man, mister
ダチ	n	-	friend, buddy (slang)
アホ	n	2	idiot, fool (casual, Kansai)
ブログ	n	0	blog
アプリ	n	-	app
コンピュータ	n	3	computer
セキュリティ	n	2	security
うざい	a	2	annoying, a pain (slang)
うざったい	a	4	annoying, a nuisance (slang)
きもい	a	2	gross, creepy (slang)
きしょい	a	-	gross, disgusting (slang)
えぐい	a	2	harsh, brutal; amazing (slang)
だるい	a	2	sluggish, tired; a drag, bothersome
ちょろい	a	2	simple, easy; easily fooled (slang)
ちっちゃい	a	3	tiny, little (casual)
ちっこい	a	-	tiny, little (casual)
めんどい	a	-	bothersome, a pain (slang)
めんどくさい	a	-	bothersome, tiresome, a pain
面倒くさい	a	-	bothersome, tiresome, a pain	めんどうくさい
むずい	a	-	hard, difficult (slang)
はずい	a	-	embarrassing (slang)
気持ちいい	a	-	pleasant, good-feeling	きもちいい
気持ち悪い	a	-	disgusting, unpleasant; feeling sick	きもちわるい
ばっくれる	v	4	to skip out, to slip away; to play dumb (slang)
ググる	v	2	to google, to look up online (slang)
ミスる	v	2	to make a mistake (slang)
パクる	v	2	to steal, to copy; to arrest (slang)
ビビる	v	2	to get scared, to get cold feet (slang)
ディスる	v	3	to diss, to insult (slang)
バズる	v	2	to go viral (slang)
テンパる	v	3	to panic, to be at one’s limit (slang)
愚痴る	v	2	to complain, to grumble	ぐちる
告る	v	2	to confess one’s love (slang)	こくる
思い留まる	v	5	to hold back, to give up an idea	おもいとどまる
解かる	v	2	to understand, to know	わかる
判かる	v	2	to understand, to know	わかる
`
export const OWN_WORDS = TEXT.trim().split('\n').map((l) => { const [word, kind, accent, meaning, kana = word] = l.split('\t'); return { word, kind: kind as Kind, accent, meaning, kana } })
