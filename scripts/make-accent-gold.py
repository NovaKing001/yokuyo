"""Writes tests/engine/accent-gold.json: high/low per mora according to pyopenjtalk-plus, for 60 everyday sentences."""
import json, pathlib, re, pyopenjtalk as p
S = """今日はとても暑いので、水をたくさん飲みました。
雨が降っているから、傘を持っていきます。
橋の端を歩かないでください。
箸で食べますか、それともフォークがいいですか。
日本語の発音は、思ったより難しいです。
すみません、駅はどこですか。
ゆっくり話してもらえますか。
昨日、友達と映画を見に行きました。
このりんごは甘くて美味しいです。
明日の朝、七時に起きなければなりません。
電車が遅れているみたいです。
コーヒーと紅茶、どちらがいいですか。
彼女は来年、大学を卒業します。
窓を開けてもいいですか。
宿題をするのを忘れてしまいました。
この部屋は静かで、とても広いです。
父は毎日、新聞を読んでいます。
子供のころ、よく川で遊びました。
早く行かないと、間に合わないよ。
日本に来てから、三年になります。
お名前は何ですか。
私の趣味は、写真を撮ることです。
冬は寒いけど、雪がきれいです。
これはいくらですか。
週末は家でゆっくり休むつもりです。
道に迷ってしまったので、地図を見せてください。
彼は医者になりたいと言っていました。
猫が庭で寝ています。
もう一度、言ってください。
会議は午後三時から始まります。
財布を落としたかもしれません。
そんなことは知りませんでした。
次の駅で降りてください。
海の水は冷たかったです。
料理を作るのが好きです。
荷物が重いから、手伝ってくれませんか。
新しい靴を買ったばかりです。
先生に聞いたら、すぐに分かりました。
空が青くて、気持ちがいいですね。
仕事が終わったら、連絡します。
山の上から町が見えます。
電気を消して、寝ましょう。
薬を飲めば、すぐ治ります。
友達に手紙を書きました。
あの店のラーメンは有名です。
犬と散歩するのが楽しい。
桜の花が咲き始めました。
電話番号を教えてください。
遊びに来てくれて、ありがとう。
もっと大きい声で話してください。
バスに乗り遅れた。
窓から富士山が見える。
飛行機は何時に着きますか。
私はお酒が飲めません。
誕生日おめでとう。
心配しなくても大丈夫だよ。
彼の話は信じられない。
なんでそんなに怒っているの。
お腹が空いたから、何か食べよう。
野菜を食べたほうがいいよ。""".split("\n")
def levels(t):
    out, cur, phrase = [], None, -1
    for x in p.make_label(p.run_frontend(t)):
        ph = x.split("-")[1].split("+")[0]
        if ph in ("sil", "pau"): cur = None; continue
        a = re.search(r"/A:(-?\d+)\+(\d+)\+(\d+)", x); f = re.search(r"/F:(\d+)_(\d+)", x)
        if (a[2], a[3]) != cur:
            if a[2] == "1": phrase += 1
            i, T = int(a[2]), int(f[2]); out.append([[], ("H" if i == 1 else "L") if T == 1 else ("H" if i > 1 and (T == 0 or i <= T) else "L"), phrase, T, int(f[1])]); cur = (a[2], a[3])
        out[-1][0].append(ph)
    return [["".join(o[0]).lower(), *o[1:]] for o in out]
root = pathlib.Path(__file__).resolve().parent.parent
json.dump([dict(text=t, morae=levels(t)) for t in S], open(root / "tests/engine/accent-gold.json", "w"), ensure_ascii=False, separators=(",", ":"))
