# 籤呼萬喚｜華人喜慶風格抽籤小工具

一款零建置、支援手機瀏覽器的現代新中式（故宮文創／溫潤宮廷風）純前端抽籤網站，專為尾牙、春酒、團康活動與親友聚會打造。打開頁面即可透過互動式**立體木質「運」字籤筒**搖籤，並以儀式感滿滿的**金榜題名捲軸**放榜公布結果。

## 功能特色

- **零建置純靜態架構**：僅含 `index.html`、`styles.css`、`app.js`，無需 Node.js、npm 或任何編譯流程，上傳 GitHub 即可直接部署至 GitHub Pages。
- **現代新中式視覺與動態**：
  - 深朱砂紅至帝王暗紅放射漸層背景、淡金祥雲回紋暗紋與緩升金粉。
  - 兩側微微擺動之宮廷紅燈籠與 5 層遮罩 Inline SVG 深檀木籤筒（中央雕字 **「運」**），竹籤密度會隨剩餘支數動態變化。
  - 三段式儀式動畫：待機微呼吸 → 物理感搖籤與金邊主籤躍出 → 金榜題名宣紙捲軸左右展開、硃砂紅印彈性蓋印與輕量 Canvas 金箔／紅瓣粒子特效。
  - 完整支援 `prefers-reduced-motion: reduce` 無障礙動態簡化。
- **Web Audio API 即時合成音效**：免外部音檔，即時合成木籤清脆碰撞聲、開榜銅鑼與五聲音階喜慶和弦、蓋印低鳴聲，並提供右上角一鍵靜音開關。
- **雙模式參與者名單**：
  - **自訂暱稱**：支援換行、半全形逗號（`,`／`，`）、頓號（`、`）與空白分隔；內建 6 位範例名單、去除重複暱稱（附復原）、即時支數統計與一鍵清空。
  - **自動帶入數字**：支援起始／結束號碼、前綴／後綴文字、位數補零、即時前幾筆預覽，並設有 1,000 支籤上限與完整輸入防呆。
- **彈性抽籤規則與歷史紀錄**：
  - 可調整抽出人數 `K`、選填獎項／批次名稱。
  - **不重複抽出模式**（預設開啟），支援多輪連續排除、剩餘不足主動提示與一鍵還原完整名單。
  - 支援 **同時放榜** 與 **逐一唱名揭示**（點擊翻牌或一鍵全部揭曉）。
  - 結果依人數自適應排版（1 人特大牌匾／2–5 人大字名牌／6–50+ 人緊湊可捲動網格）。
  - 一鍵複製純文字榜單（適合直接貼上 LINE 群組），並可於「紀錄」頁籤查閱與清空歷史紀錄。
- **手機體驗與漸進增強**：
  - Mobile-First 佈局，支援 `100dvh`、iOS Safe Area（`env(safe-area-inset-*)`）、`>= 44×44px` 觸控熱區與 `>= 16px` 輸入框字體。
  - 內建手機「搖一搖抽籤」開關（預設關閉），已妥善處理 iOS 13+ `DeviceMotionEvent.requestPermission()` 授權流程。
- **公平隨機與安全性**：
  - 採用 **Fisher-Yates 洗牌演算法**搭配 **`window.crypto.getRandomValues` Rejection Sampling** 排除 modulo bias（不支援時才降級 `Math.random()`）。
  - 所有使用者輸入與動態內容一律以 DOM `textContent` 安全渲染，杜絕 DOM XSS 風險。
  - `localStorage`、`crypto`、`AudioContext`、`navigator.vibrate` 與剪貼簿 API 皆具安全檢查與 `try/catch` 容錯。

## 檔案結構

```text
lucky-draw/
├── index.html   # 語意化頁面結構、Inline SVG 籤筒／燈籠／捲軸
├── styles.css   # 現代新中式視覺色票、Mobile-First 響應式樣式與動畫
├── app.js       # 公平隨機演算法、音效合成、狀態機與本機暫存邏輯
├── README.md    # 專案說明與 GitHub Pages 部署指南
└── .gitignore   # 忽略常見系統與編輯器暫存檔
```

> 唯一可選外部資源為 Google Fonts `Noto Serif TC`，並已於 CSS 設定完整系統繁體中文字體備援（`PingFang TC`、`PMingLiU`、`Microsoft JhengHei`、`serif`），離線環境下亦可正常呈現。

## 本機預覽方式

直接以瀏覽器開啟 `index.html`，或於專案目錄啟動任一靜態伺服器：

```bash
python3 -m http.server 8000
```

接著開啟瀏覽器瀏覽 `http://localhost:8000` 即可操作體驗。

## 開啟 GitHub Pages 步驟

1. 將本分支（`feat/lucky-draw-app`）確認並合併至 `main` 分支。
2. 前往倉庫頁面 → **Settings** → 左側選單 **Pages**。
3. 在 **Build and deployment** → **Source** 選擇 **Deploy from a branch**。
4. Branch 選擇 **`main`**、資料夾選擇 **`/ (root)`**，點擊 **Save**。
5. 等待約 1–2 分鐘建置完成，即可透過以下網址使用：
   - `https://asura4code.github.io/lucky-draw/`

## 後續可擴充方向

- **名單匯入／匯出**：支援上傳或下載 CSV／TXT 名單檔，便於大型尾牙場次管理。
- **權重／加碼籤功能**：允許特定參與者設定多支籤或依獎項群組分池抽籤。
- **多組喜慶主題配色**：新增「青花瓷藍」、「墨金玄夜」等新中式主題供自由切換。
- **放榜結果圖片匯出**：透過 Canvas 繪製高解析金榜賀卡圖片，方便保存與社群分享。
