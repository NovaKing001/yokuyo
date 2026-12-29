declare module 'kuromoji/src/Tokenizer.js' {
  export interface KuromojiToken {
    surface_form: string; word_type: 'KNOWN' | 'UNKNOWN'; word_position: number
    pos: string; pos_detail_1: string; pos_detail_2: string; pos_detail_3: string
    conjugated_type: string; conjugated_form: string; basic_form: string; reading?: string; pronunciation?: string
  }
  /** One word that could stand at a place in a sentence; start_pos counts from 1. */
  export interface ViterbiNode { name: number; type: string; cost: number; start_pos: number; length: number; left_id: number; right_id: number }
  export interface ViterbiLattice { nodes_end_at: (ViterbiNode[] | undefined)[] }
  export default class Tokenizer {
    static splitByPunctuation(text: string): string[]
    constructor(dic: unknown)
    tokenize(text: string): KuromojiToken[]
    getLattice(text: string): ViterbiLattice
    viterbi_searcher: { search(lattice: ViterbiLattice): ViterbiNode[]; connection_costs: { get(right: number, left: number): number } }
    token_info_dictionary: { getFeatures(id: string): string }
    formatter: { formatEntry(id: number, position: number, type: string, features: string[]): KuromojiToken }
  }
}
declare module 'kuromoji/src/dict/DynamicDictionaries.js' {
  export default class DynamicDictionaries {
    token_info_dictionary: { target_map: Record<number, ArrayLike<number> | undefined> }
    loadTrie(base: Int32Array, check: Int32Array): this
    loadTokenInfoDictionaries(info: Uint8Array, pos: Uint8Array, map: Uint8Array): this
    loadConnectionCosts(cc: Int16Array): this
    loadUnknownDictionaries(unk: Uint8Array, pos: Uint8Array, map: Uint8Array, cat: Uint8Array, compat: Uint32Array, invoke: Uint8Array): this
  }
}
