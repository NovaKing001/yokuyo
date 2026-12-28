declare module 'kuromoji/src/Tokenizer.js' {
  export interface KuromojiToken {
    surface_form: string; word_type: 'KNOWN' | 'UNKNOWN'; word_position: number
    pos: string; pos_detail_1: string; pos_detail_2: string; pos_detail_3: string
    conjugated_type: string; conjugated_form: string; basic_form: string; reading?: string; pronunciation?: string
  }
  export default class Tokenizer { constructor(dic: unknown); tokenize(text: string): KuromojiToken[] }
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
