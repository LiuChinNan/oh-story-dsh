import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The plugin ships one product surface: the novel workbench. The producer ruled
 * on 2026-12-19 that its author-visible copy uses one script — Simplified
 * Chinese, the same script the READMEs, `native-hooks.ts` and the model-facing
 * prompts already use. Before that ruling `story-overview.tsx` and
 * `story-flow-preset.ts` wrote Traditional labels (「工作台總覽」「流程預設」
 * 「渦輪」) while the rest of the same panel wrote Simplified (「显示的页卡」
 * 「小说」), so one screen showed two vocabularies at once.
 *
 * This test reads the shipped source and fails on any Traditional variant
 * character in code, naming the Simplified form to write instead. Comments are
 * skipped because they are not author-visible, and regex literals are skipped
 * because they must keep matching book files spelled either way — see the
 * 卷纲／卷綱 patterns in `story-flow-state.ts`, which the last case guards.
 */

const SOURCE_ROOT = "packages/dsh-plugin/src";

/**
 * Book path and file-name aliases must keep matching author files spelled either
 * way (a book created before the Simplified spelling, or one written by hand).
 * Those are data, not author-visible copy, so their Traditional entries are
 * allowed — but the fourth case below still requires each of them to carry its
 * Simplified sibling in the same alias list.
 */
const ALIAS_TABLES = [
  { file: "packages/dsh-plugin/src/creative-paths.ts", lineShape: /^\s*[\w.]+:\s*\[\s*"[a-z]/u },
  // The alias tables moved: scripts/sync-layout-contract.mjs writes the accepted
  // directory and file spellings into this generated module, and creative-paths.ts
  // only re-exports them. Without this entry the guard reads a real alias table as
  // author-visible copy and reports every legal Traditional spelling as a defect.
  { file: "packages/dsh-plugin/src/creative-paths.contract.generated.ts", lineShape: /^\s*[\w.]+:\s*\[\s*"[a-z]/u },
];

/** Traditional variant → the Simplified form to write. Grows as new copy is found. */
const TRADITIONAL_TO_SIMPLIFIED = {
  個: "个", 們: "们", 為: "为", 這: "这", 說: "说", 對: "对", 時: "时", 實: "实", 現: "现",
  義: "义", 務: "务", 麼: "么", 動: "动", 開: "开", 與: "与", 會: "会", 過: "过", 於: "于",
  並: "并", 單: "单", 複: "复", 測: "测", 護: "护", 連: "连", 續: "续", 內: "内", 應: "应",
  該: "该", 態: "态", 狀: "状", 蹤: "踪", 檔: "档", 讀: "读", 關: "关", 閉: "闭", 執: "执",
  調: "调", 數: "数", 碼: "码", 圖: "图", 頁: "页", 視: "视", 覺: "觉", 運: "运", 維: "维",
  習: "习", 藝: "艺", 減: "减", 決: "决", 訂: "订", 簡: "简", 機: "机", 極: "极", 構: "构",
  詢: "询", 報: "报", 轉: "转", 輪: "轮", 選: "选", 擇: "择", 讓: "让", 親: "亲", 別: "别",
  卻: "却", 傷: "伤", 將: "将", 師: "师", 帶: "带", 廣: "广", 慶: "庆", 願: "愿", 顯: "显",
  術: "术", 來: "来", 擊: "击", 風: "风", 熱: "热", 靜: "静", 淨: "净", 準: "准", 響: "响",
  無: "无", 潛: "潜", 點: "点", 組: "组", 結: "结", 給: "给", 絕: "绝", 統: "统", 繼: "继",
  終: "终", 緊: "紧", 線: "线", 縣: "县", 雙: "双", 難: "难", 電: "电", 項: "项", 頭: "头",
  題: "题", 順: "顺", 須: "须", 頂: "顶", 飛: "飞", 飯: "饭", 飾: "饰", 馬: "马", 駐: "驻",
  駕: "驾", 騎: "骑", 驗: "验", 體: "体", 髮: "发", 黨: "党", 齒: "齿", 龍: "龙", 總: "总",
  覽: "览", 預: "预", 設: "设", 標: "标", 記: "记", 審: "审", 寫: "写", 長: "长", 處: "处",
  裡: "里", 裏: "里", 樣: "样", 質: "质", 證: "证", 發: "发", 變: "变", 產: "产", 沒: "没",
  氣: "气", 權: "权", 殺: "杀", 歡: "欢", 滿: "满", 漢: "汉", 燈: "灯", 靈: "灵", 災: "灾",
  爾: "尔", 獨: "独", 東: "东", 樓: "楼", 夢: "梦", 場: "场", 學: "学", 寶: "宝", 尋: "寻",
  屬: "属", 異: "异", 憶: "忆", 書: "书", 確: "确", 禮: "礼", 離: "离", 種: "种", 積: "积",
  稱: "称", 穩: "稳", 競: "竞", 筆: "笔", 類: "类", 約: "约", 紅: "红", 級: "级", 紀: "纪",
  純: "纯", 紙: "纸", 紋: "纹", 細: "细", 網: "网", 聲: "声", 勝: "胜", 腦: "脑", 萬: "万",
  華: "华", 藍: "蓝", 虛: "虚", 觸: "触", 計: "计", 訊: "讯", 許: "许", 訴: "诉", 評: "评",
  詞: "词", 詩: "诗", 話: "话", 詳: "详", 語: "语", 誤: "误", 談: "谈", 請: "请", 論: "论",
  財: "财", 費: "费", 資: "资", 贏: "赢", 聞: "闻", 職: "职", 聽: "听", 節: "节", 規: "规",
  問: "问", 啟: "启", 間: "间", 陣: "阵", 階: "阶", 隨: "随", 隱: "隐", 門: "门", 陽: "阳",
  魚: "鱼", 鳥: "鸟", 雞: "鸡", 黃: "黄", 絲: "丝", 繞: "绕", 繪: "绘", 縱: "纵", 釋: "释",
  銷: "销", 錄: "录", 區: "区", 參: "参", 敘: "叙", 協: "协", 醫: "医", 廠: "厂",
  觀: "观", 綱: "纲", 檢: "检", 勢: "势", 達: "达",
};

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
/** A JavaScript regex literal: a slash that starts neither a comment nor a division. */
const REGEX_LITERAL = /(^|[^:/])\/(?:\\.|[^/\\\n])+?\/[dgimsuy]*/g;

function sourceFiles(directory) {
  const found = [];
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path));
    else if (/\.(?:ts|tsx)$/u.test(entry)) found.push(path);
  }
  return found.sort();
}

/** Keeps only code: comments and regex literals are blanked, line positions kept. */
function authorVisibleCode(text, aliasTable) {
  const withoutBlockComments = text.replace(BLOCK_COMMENT, (block) => block.replace(/[^\n]/gu, ""));
  return withoutBlockComments.split("\n").map((line) => {
    const trimmed = line.trimStart();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return "";
    if (aliasTable !== undefined && aliasTable.lineShape.test(line)) return "";
    const codeOnly = line.replace(REGEX_LITERAL, "$1");
    const commentIndex = codeOnly.search(/\s\/\//u);
    return commentIndex === -1 ? codeOnly : codeOnly.slice(0, commentIndex);
  });
}

function aliasTablesFor(file) {
  return ALIAS_TABLES.find((table) => file === table.file);
}

describe("workbench copy stays in one script", () => {
  const files = sourceFiles(resolve(SOURCE_ROOT)).map((path) => path.slice(resolve().length + 1));

  it("ships plugin source to check", () => {
    assert.ok(files.length >= 20, `expected the plugin source to be present, found ${String(files.length)} files`);
  });

  it("uses Simplified forms in every string the author can see", () => {
    const findings = [];
    for (const file of files) {
      authorVisibleCode(readFileSync(file, "utf8"), aliasTablesFor(file)).forEach((line, index) => {
        for (const [traditional, simplified] of Object.entries(TRADITIONAL_TO_SIMPLIFIED)) {
          if (line.includes(traditional)) {
            findings.push(`${file}:${String(index + 1)}: 「${traditional}」 → 「${simplified}」 in: ${line.trim().slice(0, 80)}`);
          }
        }
      });
    }
    assert.deepEqual(findings, [], "author-visible copy mixes Traditional variants into the Simplified workbench");
  });

  it("keeps matching book files spelled either way", () => {
    // Regex literals are exempt from the check above precisely for these patterns.
    // The pattern lists are generated from the shared layout authority, so the
    // guard reads that file: an older version read client/story-flow-state.ts,
    // which now imports OH_VOLUME_OUTLINE_PATTERNS instead of spelling them out.
    const contract = readFileSync(join(SOURCE_ROOT, "creative-paths.contract.generated.ts"), "utf8");
    assert.match(contract, /卷纲_第/u, "the Simplified volume-outline filename pattern must stay");
    assert.match(contract, /卷綱_第/u, "the Traditional volume-outline filename pattern must stay");
    const flowState = readFileSync(join(SOURCE_ROOT, "client/story-flow-state.ts"), "utf8");
    assert.match(
      flowState,
      /OH_VOLUME_OUTLINE_PATTERNS/u,
      "the flow must match book files through the generated pattern list, not its own copy"
    );
  });
});
