/** Everyday words the kanjium list lacks or lists only under another spelling, as lines like those of the list: surface, kana, accent. */
export const EXTRA = `良い:いい 1,いくら 1,いくつ 1,それとも 3,もう一度:もういちど 0,もう一回:もういっかい 0,ありがとう 2,でも 1,だから 1,しかし 2,そして 0,すみません 4,ごめんなさい 5,おはよう 0,こんばんは 5,
富士山:ふじさん 1,よく 1,お酒:おさけ 0,お店:おみせ 0,お水:おみず 0,お寿司:おすし 2,お皿:おさら 0,お客さん:おきゃくさん 0,お客様:おきゃくさま 4,おいしい 3,かわいい 3,うれしい 3,たのしい 3,すごい 2,ください 3`.split(/,\s*/).map((e) => { const [w, a] = e.trim().split(' '), [s, k = ''] = w.split(':'); return `${s}\t${k}\t${a}` })
