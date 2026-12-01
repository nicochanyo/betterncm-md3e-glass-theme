# MD3E Expressive Glass

以 **Material 3 Expressive (MD3E)** 為設計語言打造的網易雲音樂 PC v3（Chromium 91+）BetterNCM 主題外掛，結合 **WebGL2 Oklab 極光／專輯色彩網格背景**、**GPU 加速多層毛玻璃**、**WAAPI 逐字掃光歌詞** 與低負載滾動最佳化。

![MD3E Expressive Glass Preview](src/preview.jpg)

---

## 核心特色

1. **WebGL2 Dual Kawase 極光 & 專輯色彩網格背景**
   - **主畫面極光模式**：於 128×128 離屏 FBO 與 Oklab 感知色彩空間混合多色相，經 Dual Kawase 降／升採樣與 640×360 Interleaved Gradient Noise 抖動輸出，無色帶且低 GPU 佔用。
   - **播放頁專輯色彩網格 (`cover-mesh`)**：還原專輯封面空間取樣與 60 FPS 切歌交叉淡入淡出（`0.80s`），並提供極光與播放頁獨立亮度／對比度／暗部遮罩調節。
   - **自訂圖片與離線預烘焙**：支援本機匯入、拖曳、`Ctrl+V` 剪貼簿貼上或圖片網址，並於設定後預烘焙模糊／暗角紋理，滾動時零全螢幕模糊濾鏡重繪。

2. **WAAPI 逐字掃光與抗抖動歌詞引擎**
   - 原生進度橋接（`PlayProgress` / `Seek` / `PlayState` + Redux 時鐘雙重保護），以 WAAPI 合成器層執行逐字高亮掃描與微幅上浮，並針對句尾／切歌／系統休眠狀態做零閃爍隔離。
   - 支援大封面播放佈局與經典黑膠轉盤模式切換。

3. **三段毛玻璃渲染模式與滾動最佳化 (`perfBoost`)**
   - **流暢優先 / 平衡（預設）/ 高畫質**：在平衡模式下為底部播放列與歌單吸頂列保留低耗即時毛玻璃，其餘區域使用高效半透明表面與靜態卡片隔離（`contain: layout paint style`）。
   - **滾動期間減負**：捲動清單或主頁時自動暫停背景 WebGL 動畫並暫停列表項 hover 重繪。

4. **完整自訂工作台與多語系支援**
   - 內建調色盤按鈕與 **`Ctrl + Shift + M`** 快捷控制中心，支援 JSON 匯出／匯入與分區還原預設。
   - 內建 **繁體中文**、**简体中文**、**English** 三語即時切換。

---

## 安裝方式

### 方式一：透過 BetterNCM 外掛商店安裝（上架後）
於網易雲音樂 BetterNCM 插件商店搜尋 **MD3E Expressive Glass** 直接安裝並重啟客戶端。

### 方式二：從原始碼建置安裝
需求：Node.js 18+

```bash
git clone https://github.com/nicochanyo/betterncm-md3e-glass-theme.git
cd betterncm-md3e-glass-theme
node scripts/build.mjs
node scripts/verify.mjs
```

建置完成後會產生 `dist/md3e-glass-theme.plugin`，將其複製到 BetterNCM 外掛目錄的 `plugins` 資料夾並重啟網易雲音樂即可。

> [!NOTE]
> 若同時安裝其他 NCM v3 主題（例如 `material-u-theme-ncmv3`），請於 BetterNCM 外掛管理中擇一啟用，以免 CSS Token 互蓋。

---

## 問題回饋與開源協議

- **問題回饋 / 功能建議**：[GitHub Issues](https://github.com/nicochanyo/betterncm-md3e-glass-theme/issues)
- **開源協議**：本專案遵循 [GNU General Public License v3.0](LICENSE)（GPL-3.0）釋出，符合 BetterNCM 外掛開源規範。
