/**
 * The mouth cut in half, facing left, as numbers. Drawn for Yokuyo after published descriptions of Japanese sounds
 * (Vance, The Sounds of Japanese; Maekawa's MRI studies of the tap); a schematic, not a scan of a person.
 * Units are those of a 400 x 380 picture.
 */
export type P = [x: number, y: number]
export interface Shape {
  /** surface of the tongue, from the root in the throat to the tip: 8 points */
  tongue: P[]
  /** how far the jaw hangs, 0 = teeth nearly together */
  jaw: number
  /** gap between the lips; 0 = shut */
  lips: number
  /** how far the lips are pushed forward; below 0 = spread */
  round: number
  /** 0 = the soft palate closes the nose, 1 = it hangs down and air goes through the nose */
  nose: number
}
export interface Step {
  shape: Shape
  /** what happens here, in a few words */
  say: string
  /** ms this step lasts when it is shown at speaking speed */
  ms: number
  /** where to look: the place of contact or of the narrow gap */
  spot?: P
  /** closed: nothing passes; narrow: the air hisses */
  touch?: 'closed' | 'narrow'
  voice?: boolean
  air?: 'mouth' | 'nose' | 'both'
}
const s = (tongue: P[], jaw: number, lips: number, round = 0, nose = 0): Shape => ({ tongue, jaw, lips, round, nose })

// root, lower back, upper back, dorsum, body, front, blade, tip
export const TONGUES = {
  a: s([[292, 330], [302, 284], [296, 238], [262, 206], [215, 196], [172, 200], [138, 208], [112, 214]], 30, 26),
  i: s([[284, 330], [278, 284], [264, 232], [236, 178], [200, 149], [163, 151], [134, 178], [112, 200]], 6, 13, -5),
  u: s([[286, 330], [286, 284], [282, 230], [262, 178], [226, 158], [184, 166], [146, 190], [119, 203]], 8, 9, 1),
  e: s([[286, 330], [284, 284], [274, 236], [246, 192], [206, 168], [166, 170], [135, 190], [112, 206]], 15, 17, -3),
  o: s([[290, 330], [299, 284], [298, 232], [276, 186], [238, 178], [192, 192], [152, 205], [124, 212]], 16, 13, 5),
  /** English "oo" as in "food": further back, lips pushed out */
  oo: s([[290, 330], [296, 284], [298, 224], [280, 168], [242, 160], [196, 180], [154, 200], [126, 211]], 9, 8, 15),
  t: s([[286, 330], [286, 284], [278, 238], [248, 200], [206, 182], [164, 173], [131, 161], [111, 169]], 6, 14),
  s: s([[286, 330], [286, 284], [278, 238], [248, 200], [206, 184], [164, 177], [134, 170], [112, 176]], 4, 12),
  sh: s([[284, 330], [280, 284], [266, 234], [236, 182], [198, 153], [162, 145], [137, 160], [114, 190]], 4, 12),
  tch: s([[284, 330], [280, 284], [266, 234], [236, 182], [198, 153], [160, 133], [129, 155], [112, 180]], 4, 12),
  /** English "sh": lips pushed out, tip up, body lower */
  esh: s([[288, 330], [290, 284], [280, 236], [252, 192], [214, 176], [174, 172], [143, 166], [121, 180]], 4, 14, 12),
  hi: s([[284, 330], [278, 284], [263, 231], [234, 174], [199, 143], [163, 145], [134, 172], [112, 197]], 5, 13, -4),
  k: s([[286, 330], [287, 284], [288, 222], [270, 146], [234, 136], [188, 162], [148, 190], [120, 204]], 9, 14),
  tap: s([[288, 330], [292, 284], [286, 238], [254, 205], [210, 194], [168, 187], [138, 176], [122, 160]], 11, 15),
  tapUp: s([[288, 330], [292, 284], [286, 238], [254, 205], [210, 195], [168, 192], [135, 190], [113, 188]], 13, 16),
  /** English r: the tip is bunched up and touches nothing */
  er: s([[290, 330], [298, 284], [292, 236], [258, 190], [216, 170], [178, 168], [150, 172], [142, 182]], 9, 12, 9),
  el: s([[290, 330], [298, 284], [296, 232], [268, 190], [224, 192], [174, 198], [136, 180], [112, 167]], 11, 15),
  uvular: s([[286, 330], [290, 284], [292, 230], [284, 184], [248, 164], [200, 178], [156, 198], [126, 208]], 9, 12, 0, 1),
  j: s([[284, 330], [278, 284], [264, 232], [235, 176], [199, 146], [163, 149], [134, 176], [112, 199]], 7, 13),
} satisfies Record<string, Shape>
export type TongueId = keyof typeof TONGUES
/** A tongue shape with other lips or an open nose. */
export const withParts = (id: TongueId, over: Partial<Omit<Shape, 'tongue'>>): Shape => ({ ...TONGUES[id], ...over })

export function blend(a: Shape, b: Shape, t: number): Shape {
  const m = (x: number, y: number) => x + (y - x) * t
  return { tongue: a.tongue.map((p, i) => [m(p[0], b.tongue[i][0]), m(p[1], b.tongue[i][1])]), jaw: m(a.jaw, b.jaw), lips: m(a.lips, b.lips), round: m(a.round, b.round), nose: m(a.nose, b.nose) }
}

const f = (n: number) => +n.toFixed(1)
/** A smooth curve through points (Catmull-Rom). */
export function smooth(p: P[], move = true): string {
  let d = move ? `M${f(p[0][0])} ${f(p[0][1])}` : ''
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], e = p[Math.min(p.length - 1, i + 2)]
    d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}`
  }
  return d
}
export const tonguePath = ({ tongue, jaw }: Shape): string => {
  const [tx, ty] = tongue[7]
  // round the tip, then along the underside to the floor of the mouth
  return `${smooth(tongue)}C${f(tx - 9)} ${f(ty + 3)} ${f(tx - 7)} ${f(ty + 13)} ${f(tx + 6)} ${f(ty + 14)}C${f(tx + 26)} ${f(ty + 17)} ${f(tx + 34)} ${f(222 + jaw * 0.6)} ${f(tx + 38)} ${f(246 + jaw * 0.6)}C${f(tx + 52)} ${f(286 + jaw * 0.5)} 206 ${f(318)} 232 330Z`
}

/** The head above the mouth: nose, upper lip, teeth and the roof of the mouth, up to where the soft palate begins. */
export function upperPath({ lips, round }: Shape): string {
  const lx = 62 - round, ly = 193 - lips * 0.2
  return `M112 30C98 52 92 70 88 84C78 104 58 124 50 137C46 147 52 154 63 153C69 153 72 157 71 162C70 167 ${f(lx + 3)} ${f(ly - 22)} ${f(lx - 2)} ${f(ly - 13)}C${f(lx - 7)} ${f(ly - 3)} ${f(lx + 2)} ${f(ly + 2)} ${f(lx + 13)} ${f(ly)}C${f(lx + 23)} ${f(ly - 3)} 92 ${f(ly - 6)} 93 170L95 190C97 194 102 194 103 189L108 165C113 164 118 162 122 157C132 141 150 128 176 125C204 122 232 127 252 137`
}
/** Upper surface of that, closing the shape: the floor of the nose. */
export const UPPER_BACK = 'L252 124C226 113 176 110 142 113C124 114 108 118 100 126C98 106 108 86 130 78C180 66 240 70 296 92C316 100 330 108 334 128L372 128L372 30Z'
/** The soft palate, up against the back wall or hanging down. */
export function velumPath({ nose }: Shape): string {
  const tx = 322 - 30 * nose, ty = 152 + 34 * nose, mx = 292 - 8 * nose, my = 138 + 14 * nose
  return `M250 124C272 ${f(121 + 5 * nose)} ${f(mx + 8)} ${f(my - 17)} ${f(tx - 1)} ${f(ty - 14)}C${f(tx + 5)} ${f(ty - 6)} ${f(tx + 5)} ${f(ty + 10)} ${f(tx - 3)} ${f(ty + 12)}C${f(tx - 12)} ${f(ty + 10)} ${f(mx + 2)} ${f(my + 12)} ${f(mx - 14)} ${f(my + 8)}C276 ${f(142 + 6 * nose)} 262 141 250 137Z`
}
export const THROAT = 'M334 126C328 150 326 176 327 206C328 256 334 300 334 372L372 372L372 126Z'
/** Lower lip, teeth, chin and the floor of the mouth. */
export function lowerPath({ lips, round, jaw }: Shape): string {
  const lx = 64 - round, ly = 193 + lips * 0.8, d = jaw * 0.75
  return `M${f(lx + 13)} ${f(ly)}C${f(lx + 2)} ${f(ly - 3)} ${f(lx - 7)} ${f(ly + 3)} ${f(lx - 2)} ${f(ly + 14)}C${f(lx + 2)} ${f(ly + 24)} 72 ${f(ly + 27)} 71 ${f(236 + d)}C62 ${f(252 + d)} 64 ${f(272 + d)} 84 ${f(284 + d)}C110 ${f(298 + d)} 160 ${f(302 + d * 0.6)} 192 ${f(318 + d * 0.3)}C206 326 212 344 214 372L262 372C262 350 250 336 232 330C190 322 150 ${f(286 + d * 0.6)} 128 ${f(258 + d)}C118 ${f(246 + d)} 112 ${f(238 + d)} 110 ${f(226 + d)}L107 ${f(200 + d)}C106 ${f(196 + d)} 100 ${f(196 + d)} 99 ${f(200 + d)}L95 ${f(218 + d)}C93 ${f(212 + d)} ${f(lx + 26)} ${f(ly + 3)} ${f(lx + 13)} ${f(ly)}Z`
}
