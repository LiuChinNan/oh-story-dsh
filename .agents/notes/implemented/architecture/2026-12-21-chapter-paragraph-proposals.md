# Agent Note: 章節正文可以按段落部分接受

Status: Implemented

## Problem

章節正文是唯一沒有段落單位的文件：提案的 item 必須指定 section，但正文是 Markdown，沒有宣告 section，所以現行提案只能整檔寫入。作者要嘛全收，要嘛全退，不能只收其中幾段。製作人已裁定「正文先當候選，按段部分接受很重要」。

## Decision

- 章節的提案 item 可以用 `section: "p<N>"` 指第 N 段（1 起算，段落＝空行之間的區塊）。
- `proposal accept` 依段落套用：只替換被接受的段落，其他段落與分隔符逐位元組保留。同一個提案裡同一段落不得有兩個 item。
- 這一版只投影 `replace`。`append`／`delete` 會移動後續段落的編號，需要自己的排序規則，先拒絕並說清楚。
- 同一章不能在同一輪同時有整檔 item 與段落 item：整檔寫入會蓋掉段落合併。
- 既有的 `before_md5` 仍守住整檔基準；段落索引只在該基準上解釋。

## Alternatives considered

- 維持整檔提案：拒絕，這正是要解的問題。
- 每個段落一個 target（例如 `chapter:1#p2`）：target 是檔案身分，段落不是另一個檔案；而且 ref 的格式會與設定文件的 `#section` 混淆。
- item 增加 `before` 原文，接受時比對段落內容：更安全，但要改 proposal schema，且 `before_md5` 已守住基準檔。暫不。

## Consequences

- 寫作流程要改成每段一個 item，作者才有東西可部分接受；在那之前這個能力不會被使用。
- 插入與刪除段落尚未支援；作者若要新增段落，仍得走整檔提案。
- 段落索引是位置，不是穩定身分；檔案在提案後被改過時，`before_md5` 會先拒絕。

## Verification

- `pnpm test:scripts`：1474 pass，0 fail。
- `proposal.test.mjs` 新增兩個案例：只接受 p1 時 p2 保持原文且狀態為 rejected；越界段落被拒，檔案不動。
