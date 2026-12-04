// 機体の国籍(登録国)と登録記号(レジ番)。国籍記号と各国の一般的な書式(旅客機で使われる範囲)で検証する
export interface Registry { country: string; name: string; prefix: string; pattern: RegExp; example: string }

const R = (country: string, name: string, prefix: string, body: string, example: string): Registry =>
  ({ country, name, prefix, pattern: new RegExp(`^${prefix.replace("-", "\\-")}${body}$`), example });
const L3 = "[A-Z]{3}", L4 = "[A-Z]{4}";

export const REGISTRIES: Registry[] = [
  R("JP", "日本", "JA", "[0-9][0-9A-Z]{3}", "JA801A"),
  R("US", "アメリカ", "N", "[1-9](?:[0-9]{0,4}|[0-9]{0,3}[A-HJ-NP-Z]|[0-9]{0,2}[A-HJ-NP-Z]{2})", "N123AB"),
  R("KR", "韓国", "HL", "[0-9]{4}", "HL7201"),
  R("CN", "中国", "B-", "[0-9]{4}|[0-9]{3}[A-Z]", "B-1234"),
  R("TW", "台湾", "B-", "[0-9]{5}", "B-18901"),
  R("HK", "香港", "B-", "[HKL][A-Z]{2}", "B-HNA"),
  R("MO", "マカオ", "B-", "M[A-Z]{2}", "B-MAA"),
  R("PH", "フィリピン", "RP-C", "[0-9]{4}", "RP-C3501"),
  R("VN", "ベトナム", "VN-A", "[0-9]{3}", "VN-A321"),
  R("TH", "タイ", "HS-", L3, "HS-TKA"),
  R("MY", "マレーシア", "9M-", L3, "9M-MXA"),
  R("SG", "シンガポール", "9V-", L3, "9V-SMA"),
  R("ID", "インドネシア", "PK-", L3, "PK-GIA"),
  R("IN", "インド", "VT-", L3, "VT-ANA"),
  R("AU", "オーストラリア", "VH-", L3, "VH-OQA"),
  R("NZ", "ニュージーランド", "ZK-", L3, "ZK-NZE"),
  R("AE", "アラブ首長国連邦", "A6-", L3, "A6-EAA"),
  R("QA", "カタール", "A7-", L3, "A7-BAA"),
  R("SA", "サウジアラビア", "HZ-", "[A-Z]{2,4}", "HZ-AKA"),
  R("IL", "イスラエル", "4X-", L3, "4X-EDA"),
  R("TR", "トルコ", "TC-", L3, "TC-JJA"),
  R("EG", "エジプト", "SU-", L3, "SU-GDA"),
  R("ET", "エチオピア", "ET-", L3, "ET-ASA"),
  R("KE", "ケニア", "5Y-", L3, "5Y-KZA"),
  R("ZA", "南アフリカ", "ZS-", L3, "ZS-SNA"),
  R("GB", "イギリス", "G-", L4, "G-EUPA"),
  R("IE", "アイルランド", "EI-", L3, "EI-DAA"),
  R("FR", "フランス", "F-", L4, "F-GKXA"),
  R("DE", "ドイツ", "D-", L4, "D-AIZA"),
  R("NL", "オランダ", "PH-", L3, "PH-BXA"),
  R("BE", "ベルギー", "OO-", L3, "OO-SNA"),
  R("CH", "スイス", "HB-", L3, "HB-JNA"),
  R("AT", "オーストリア", "OE-", L3, "OE-LBA"),
  R("IT", "イタリア", "I-", L4, "I-ADJA"),
  R("ES", "スペイン", "EC-", L3, "EC-MXA"),
  R("PT", "ポルトガル", "CS-", L3, "CS-TJA"),
  R("GR", "ギリシャ", "SX-", L3, "SX-DNA"),
  R("DK", "デンマーク", "OY-", L3, "OY-KAA"),
  R("SE", "スウェーデン", "SE-", L3, "SE-ROA"),
  R("NO", "ノルウェー", "LN-", L3, "LN-RRA"),
  R("FI", "フィンランド", "OH-", L3, "OH-LXA"),
  R("PL", "ポーランド", "SP-", L3, "SP-LRA"),
  R("RU", "ロシア", "RA-", "[0-9]{5}", "RA-73001"),
  R("CA", "カナダ", "C-", "[FG][A-Z]{3}", "C-FIUA"),
  R("MX", "メキシコ", "XA-", L3, "XA-AMA"),
  R("BR", "ブラジル", "P", "[PRST]-[A-Z]{3}", "PR-XBA"),
  R("AR", "アルゼンチン", "LV-", L3, "LV-FNA"),
  R("CL", "チリ", "CC-", L3, "CC-BAA"),
  R("CO", "コロンビア", "HK-", "[0-9]{4}", "HK-5200"),
  R("PE", "ペルー", "OB-", "[0-9]{4}", "OB-2010"),
];
export const registryOf = (country: string) => REGISTRIES.find((r) => r.country === country);

/** 登録記号の検証。問題があれば理由、なければ null */
export function regProblem(country: string, reg: string): string | null {
  const r = registryOf(country); if (!r) return `登録国 ${country} は未対応`;
  if (!r.pattern.test(reg)) return `${r.name}の登録記号は「${r.prefix}…」の書式(例: ${r.example})`;
  return null;
}

/** 未使用の登録記号を提案(例の末尾を1文字ずつ進める) */
export function suggestReg(country: string, used: Set<string>): string {
  const r = registryOf(country)!; const base = r.example;
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";
  for (let i = 0; i < chars.length ** 2; i++) {
    const cand = base.slice(0, -2) + (/[0-9]$/.test(base) ? String(i % 100).padStart(2, "0") : chars[Math.floor(i / chars.length) % chars.length] + chars[i % chars.length]);
    if (r.pattern.test(cand) && !used.has(cand)) return cand;
  }
  return base;
}
