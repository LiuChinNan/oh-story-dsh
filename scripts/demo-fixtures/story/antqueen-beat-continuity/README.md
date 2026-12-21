# antqueen-beat-continuity：前提規則的最小 fixture

這一本書只為了一件事：驗證拍的連續性檢查。它不追求模組覆蓋，也不從來源書重新推導；它是最小的可讀輸入，讓 `scripts/tests/beat-continuity.test.mjs` 不必在測試裡手寫大綱。

## 檔案

- `chapters/第001章_十八歲的流星.md`：第一章的短節錄。句子取自 `../蟻后的前夜/chapters/`，段落之間補空行，讓 `p<N>` 有段落可指。
- `outline/chapter-cuts.json`：第一章對應 `beat-01`、`beat-02`。
- `outline/sequence-001.json`：兩拍的 `declared` intents。`beat-01` 建立 `characters.d14a0345d6a41c15.knowledge.ant-queen`，`beat-02` 要揭示同一個 path。

## 它證明什麼

- 只接受 `beat-02` 時，揭示沒有前置，工具拒絕並點名斷點。
- 作者帶 `--override <理由>` 時可以裁決，理由記在該拍。
- 同時接受兩拍時不需要理由。

## 維護

大綱的 `declared` 是這個 fixture 的熵，不是來源書的事實。改它就要同步 `beat-continuity.test.mjs` 的斷言；不要從來源書重新複製，來源書的 `declared` 是空的。
