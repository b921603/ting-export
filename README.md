<p align="center"><img src="docs/icon-512.png" alt="ting-export logo" width="144"></p>

# ting-export — 英語聽力／西語聽力 訂閱與收藏夾分類樹 匯出備份與整理工具

把你追蹤的**頻道**、**收藏夾分類樹**完整匯出成 Markdown／Protocol v2 JSON 備份，並支援以**宣告式對帳（Reconcile）**安全批次整理收藏夾結構與排序。

- **網頁版**：**https://b921603.github.io/ting-export/** — 免安裝，直接在瀏覽器完成「匯出備份（唯讀）」、「一鍵複製 AI 整理提示詞」與「容錯匯入整理（對帳）」，帳密只存在目前分頁記憶體中
- **AI 輔助整理閉環（v2.1）**：匯出後自動生成高 Token 效率的精簡頻道清單與整理提示詞，一鍵貼給 ChatGPT / Gemini / Claude 整理（預設即引導啟用**一頻多夾**，進階用戶亦可自訂提示詞模板）；貼回 AI 回覆時自動剝離 Markdown 區塊並從線上快照補全 `item_type` 與名稱
- **命令列版（CLI）**：跨平台純 Node.js（Windows / macOS / Linux），零第三方依賴、免下載任何外部二進位檔，含憑證自動刷新
- **一頻多夾（跨收藏夾歸屬）**：原生支援將同一個跨領域頻道穩定加入多個收藏夾，突破 App 端單向移動限制，整理大體系分類樹不再被迫二選一
- **安全優先設計**：匯出階段全程唯讀；匯入整理強制先下載線上快照備份、提供 Dry-Run 差異預覽、內建防誤退訂安全閘門，並於 6 階段安全套用後自動驗證差異歸零

---

## ✨ 特色能力：一頻多夾（單頻道跨多個收藏夾）

日常在 App 裡整理收藏夾時，單一頻道往往只能「移動」到一個資料夾；但像深度長訪談或學科公開課常同時橫跨兩個領域（例如 *Lex Fridman Podcast* 既是「深度思想長訪談」也是「人工智慧與前沿科技」）。

透過 `ting-export` 的 **Protocol v2 宣告式對帳**，你只需要在目標 JSON 中把同一個頻道的 `{ "uuid", "item_type" }` 放入兩個（或多個）收藏夾的 `channels` 清單，工具便會在套用階段**自動以「先追加歸屬、再驗證保留、最後清理舊歸屬」的安全順序**同步到雲端，穩定保留一頻多夾而不覆蓋既有歸屬，並在匯出與 Dry-Run 摘要中即時統計**跨夾頻道數**。

```json
{
  "schema": "ting-tree/v2",
  "lang": "en",
  "collections": [
    {
      "name": "8-1 深度思想與跨領域長訪談",
      "channels": [
        { "uuid": "1784879f-...", "item_type": 7, "title": "Lex Fridman Podcast" }
      ]
    },
    {
      "name": "4-1 人工智慧與前沿科技產業",
      "channels": [
        { "uuid": "1784879f-...", "item_type": 7, "title": "Lex Fridman Podcast" }
      ]
    }
  ]
}
```

> 建議每個跨領域精選頻道控制在 2～3 個收藏夾內，兼顧探索效率與結構清爽。

---

## 網頁版

打開 <https://b921603.github.io/ting-export/>：

### 1. 匯出備份（唯讀）＋ 一鍵複製 AI 整理提示詞
1. 選擇語言版本（英語／西語）並輸入帳號密碼
2. 點選「匯出分類樹」→ 檢視收藏夾／頻道統計、跨夾頻道數、完整性狀態與預覽
3. 下載 **Markdown**（人類閱讀備份）或 **JSON (v2)**（完整備份）
4. **用 AI 整理分類（最省力閉環）**：
   - 直接點選 **「📋 一鍵複製 AI 整理提示詞」**（或下載 `.txt`），貼給 ChatGPT / Gemini / Claude 即可自動設計收藏夾架構
   - **預設即享用「一頻多夾」**：內建提示詞會明確引導 AI 將跨領域優質頻道放入 2～3 個相關收藏夾，並要求保留所有既有頻道 UUID（零誤退訂）
   - **進階自訂提示詞模板**：展開「⚙ 進階：自訂提示詞模板」即可客製自己的分類規則，支援 `{{CHANNELS}}` 佔位符（若省略會自動附於文末），修改會暫存於本分頁 `sessionStorage` 並可隨時「↺ 還原預設」

### 2. 容錯匯入整理（對帳）
1. 切換至「匯入整理（對帳）」分頁，**直接貼上 AI 回覆的整段文字**（支援自動剝離 ```` ```json ... ``` ```` 與說明文字）或上傳 `.json` / `.txt` 檔案
2. **精簡 UUID 清單自動補全**：AI 只需輸出 `channels: ["uuid1", "uuid2"]`（或 `{ "uuid": "..." }`），工具會在 Dry-Run 階段自動從你的線上快照補全正確的 `item_type`（`1` 或 `7`）、標題與簡介；若包含未訂閱的新頻道，仍強制要求明確提供合法 `item_type`（零幽靈列風險）
3. **預設收件匣規則**：若 AI 輸出未列出預設收件匣（`默认收藏夹`），工具會自動將其視為清空收件匣 `channels: []`；若因此造成任何既有頻道未被歸入任何自訂夾，**防誤退訂安全閘門**仍會立即攔截並列出遺漏清單
4. 按「🔍 預覽差異（Dry-Run）」檢視新建／改名／新增歸屬／移除舊歸屬／刪空舊夾／排序調整清單
5. 確認無誤後按「🚀 正式套用」→ 自動先下載線上快照備份 → 執行 6 階段安全寫入 → 最終零差異驗證

### 網頁版連線通道順序（嚴格順序切換，無第三方公共代理）
1. **同源通道**：若使用你自行部署的 Cloudflare Worker 或 `node server.cjs`，自動走同源 `/relay`
2. **本地通道（推薦）**：網頁會自動偵測 `http://127.0.0.1:8788`，零雲端中轉，提供兩種啟動方式：
   - **Node.js 免下載（推薦給已安裝 Node 18+）**：執行 `npx github:b921603/ting-export relay`（或於專案內執行 `node relay-cli.cjs`）
   - **免安裝執行檔（GitHub Releases）**：前往 [Releases (`local-channel`)](https://github.com/b921603/ting-export/releases/tag/local-channel) 下載對應平台執行檔並以 `SHA256SUMS.txt` 校驗：
     - **Windows 11 SmartScreen 解鎖說明**：因未購買付費商業簽章，首次雙擊 `.exe` 若跳出「Windows 已保護您的電腦」，請點 **「更多資訊」→「仍要執行」**（或右鍵「內容」勾選底部「解除封鎖」）。若連接埠 `8788` 已被占用，程式會顯示中文排錯提示並等待按 Enter，不會靜默閃退。
3. **專用 Worker 通道**：無本地通道時自動使用內建 Worker 中繼（也可將 `worker/` 部署到你自己的 Cloudflare 帳號，一個網址即包含完整網頁與通道）

---

## 命令列版（CLI）

需要 Node.js >= 18，免 `npm install`、免下載外部安裝包：

```bash
git clone https://github.com/b921603/ting-export.git
cd ting-export

# 1. 匯出備份（唯讀，預設同時輸出 .md 與 .v2.json）
node ting-export.cjs export -u 你的帳號 -p 你的密碼
node ting-export.cjs export -u 你的帳號 -p 你的密碼 -l es
node ting-export.cjs export -u 帳號 -p 密碼 -o 我的清單.md --json 我的清單.v2.json

# 2. 宣告式整理：先 Dry-Run 預覽差異（預設不寫入，並自動備份線上快照）
node ting-export.cjs reconcile -i target.v2.json -u 你的帳號 -p 你的密碼

# 3. 確認差異無誤後正式套用（6 階段安全寫入 + 最終零差異驗證）
node ting-export.cjs reconcile -i target.v2.json -u 你的帳號 -p 你的密碼 --apply
```

支援環境變數：`TING_ACCOUNT`、`TING_PASSWORD`（可省略 `-u` / `-p`）、`TING_RUNTIME`（進階選用）。  
加上 `--no-cache` 可略過本機憑證快取。

---

## Protocol v2 分類樹格式（匯出／匯入通用）

```json
{
  "schema": "ting-tree/v2",
  "lang": "en",
  "collections": [
    {
      "id": "<現有收藏夾 uuid，新建可省略>",
      "name": "新收藏夾名稱",
      "rename_from": "舊收藏夾名稱（選填，用於原地改名）",
      "is_default": false,
      "description": "收藏夾簡介",
      "channels": [
        { "uuid": "<頻道 uuid>", "item_type": 1, "title": "頻道名稱" }
      ]
    }
  ]
}
```

### 6 階段安全對帳原則
1. **新建目標收藏夾**：先建立新收藏夾
2. **原地改名／更新描述**：優先透過 `id` 或 `rename_from` 原地更新，不破壞原有收藏夾 ID
3. **先加後刪（批量追加歸屬）**：每批 25 筆寫入目標歸屬，嚴格保留每個頻道的精確 `item_type`（`1` 或 `7`）
4. **保留頻道確認閘門**：在執行任何移除前，逐一重讀目標收藏夾確認所有保留頻道皆至少安全存在於 1 個目標夾
5. **移除舊歸屬與安全刪空夾**：刪除任何舊收藏夾前強制確認 `child_count === 0` 且實際頻道數為 `0`
6. **全陣列排序與最終零差異驗證**：對收藏夾與夾內頻道傳入完整 UUID 陣列排序，完成後自動重讀並驗證剩餘差異為 `0`

---

## 自架與進階選項

### 自架網頁服務
```bash
node server.cjs
# → http://0.0.0.0:8787（PORT 可自訂）
```

### 重新建置網頁與 Worker（開發者）
網頁核心邏輯與 CLI 共用 `lib/{signer,protocol,ai-helper,reconcile}.cjs` 單一來源：
```bash
npm run build   # 建置 docs/index.html 與 worker/relay.js
npm test        # 執行全套自動化測試
```

### GitHub Actions 定時／手動備份（建議用於私有 fork）
在 fork 的 `Settings → Secrets → Actions` 設定 `TING_ACCOUNT` 與 `TING_PASSWORD`，手動執行 `ting-export` workflow 即可於 Artifact 下載 `.md` 與 `.v2.json`。

---

## 隱私與安全

- **命令列版**：直連目標服務，憑證依帳號與語言獨立快取於 `~/.ting-export/token-{en|es}-<hash>.json`（權限 `0600`），避免多帳號切換互相覆蓋，刪除檔案即登出
- **網頁版**：帳密僅存在瀏覽器分頁記憶體；逐請求診斷僅存於 `sessionStorage`（關閉分頁即清除），絕不經過任何第三方公開代理
- **零個人隱私落盤**：匯出 JSON 自動遞迴過濾帳號識別碼、暱稱、頭像等個人識別欄位

## 免責聲明

- 本專案為獨立個人開源工具，與任何第三方聽力服務營運商無關；僅供**個人備份與整理自己帳號的訂閱資料**使用
- 請勿用於他人帳號或任何商業用途，並請遵守相關服務條款
- 若上游介面變動導致失效，歡迎開 issue 附上匿名錯誤資訊（**切勿附上帳號、密碼或憑證**）

## License

MIT（見 [LICENSE](LICENSE)）
