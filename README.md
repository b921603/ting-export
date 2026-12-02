<p align="center"><img src="docs/icon-512.png" alt="ting-export logo" width="144"></p>

# ting-export — 每日英语听力／西语听力 訂閱與分類樹匯出

把你追蹤的**頻道**、**各收藏夾歸屬**一次匯出成 Markdown／JSON 清單備份。

- **網頁版（推薦）**：**https://b921603.github.io/ting-export/** —— 在瀏覽器直接匯出，帳密只存在你自己的分頁裡
- **命令列版**：本 repo，本機直連官方伺服器，含 token 自動刷新
- 全程**唯讀**：只登入與讀取，不寫入、不刪除、不簽到

> 本 repo 不含任何帳號密碼，也不含任何官方二進位檔案；執行所需的本地元件由
> 初始化腳本在首次執行時從官方公開安裝包自動取得（僅存於你自己機器的快取目錄）。

---

## 網頁版

打開 <https://b921603.github.io/ting-export/>：

1. 選產品（英语／西语）
2. 輸入你自己的帳號密碼
3. 按「登入並匯出」→ 顯示統計與預覽 → 下載 Markdown／JSON

瀏覽器的安全模型需要一個「通道」代為轉發請求。網頁的通道順序：

1. **本地通道**（推薦）：
   - 下載[雙擊即用版](https://github.com/b921603/ting-export/releases/latest/download/ting-relay-windows-amd64.exe)（Windows）／[macOS 版](https://github.com/b921603/ting-export/releases/latest/download/ting-relay-darwin-arm64)（免安裝，雙擊執行）
   - 或終端機執行 `npx github:b921603/ting-export relay`（需 Node.js）
   - 網頁自動偵測 `127.0.0.1:8788`——零雲端、零設定、只在你的機器上
2. **服務引擎版**：`worker/` 目錄一鍵部署到 Cloudflare 後，那個網址**本身就是完整服務**（網頁＋通道一體），分享給任何人直接用
3. **公用通道**：留空時自動嘗試（公用轉發服務經常飽和，不通不是你的問題）

## 命令列版

```bash
git clone https://github.com/b921603/ting-export.git
cd ting-export
node ting-export.cjs -u 你的帳號 -p 你的密碼            # 英语听力
node ting-export.cjs -u 你的帳號 -p 你的密碼 -l es      # 西语听力
node ting-export.cjs -u 帳號 -p 密碼 -o 我的清單.md    # 指定輸出檔
node ting-export.cjs --setup                           # 只先準備執行元件
```

完成後輸出類似：

```
✓ 完成：43 個收藏夾 / 291 個頻道 → ./ting-订阅与分类树-en-2026-11-28.md
```

環境變數：`TING_ACCOUNT` / `TING_PASSWORD` / `TING_RUNTIME`（自備元件路徑）。

### 自架網頁服務（選用）

```bash
node server.cjs
# → http://0.0.0.0:8787（PORT=9000 可換埠）
```

或用 GitHub README 頂部的 Render／Koyeb 一鍵部署，或：

```bash
curl -fsSL https://raw.githubusercontent.com/b921603/ting-export/main/deploy/oracle-vm.sh | sudo bash
```

### GitHub Actions 版（選用，建議私有 repo）

到你的 fork 設定 `Settings → Secrets → Actions` 加入 `EUDIC_ACCOUNT` 與
`EUDIC_PASSWORD`，手動觸發 `ting-export` workflow，匯出檔會上傳為 Artifact。

## token（cookie）自動刷新

- token 快取在 `~/.ting-export/token-{en|es}.json`
- 每次執行先驗快取 token；**失效自動重新登入換新 token**，全程無感
- 刪除該檔即等於登出

## 隱私

- 命令列版：帳密只進你自己的機器，直連官方伺服器，無任何中轉
- 網頁版：帳密只存在瀏覽器分頁記憶體；若使用你自己部署的傳輸服務，請求也只經過你自己的實例
- 本專案不收集、不儲存、不上傳任何使用者資料

## 常見問題

**Q：首次執行要下載什麼？**
命令列版首次執行會自動取得執行所需的本地元件（約 300MB，只一次），之後走快取。

**Q：網頁版匯出失敗？**
九成是公用傳輸通道壅塞。按頁面的「通道診斷」看狀態；或照「推薦」卡部署你自己的
傳輸服務（約 2 分鐘），一勞永逸。完全不想碰部署就用命令列版。

**Q：登入失敗 401？**
確認帳密正確；第三方登入（無密碼）的帳號不適用。

**Q：會動我帳號裡的資料嗎？**
不會。本工具唯讀。

## 免責聲明

- 本專案與上海倩言（Eudic）無關；僅供**個人備份自己帳號的訂閱資料**使用
- 請勿用於他人帳號或商業用途，並遵守官方服務條款
- 官方介面可能隨版本變動；若失效歡迎開 issue 附上錯誤輸出（**切勿附帳密或 token**）

## License

MIT（見 LICENSE；官方發布的執行元件不在授權範圍內）
