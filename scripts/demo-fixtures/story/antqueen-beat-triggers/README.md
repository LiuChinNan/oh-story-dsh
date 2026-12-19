# antqueen-beat-triggers

從 antqueen 群組的契約合成的最小 beat／trigger fixture：章卡帶章級觸發欄位，正本（sequence）帶場景與
它的 `beats`（每一拍的 `declared` 意圖與 `forbidden` 禁區），一份固定 ordinal 的觸發日誌，以及五段帶
`<span x-beat="…" x-pov="…">` 標記的正文。段落對應哪一拍就是正文的 span（span_contract.js），另有
一份 beat map 檔案的時代已經過去。給觸發排序、beat 框架與節拍表驗證的單元測試用，不是正文刪節。
