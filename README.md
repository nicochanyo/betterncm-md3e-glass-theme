# MD3E Expressive Glass

適用於網易雲音樂 PC 端 3.x（BetterNCM）的毛玻璃與 Material 3 風格主題外掛。

![Preview](src/preview.jpg)

## 功能說明

### 背景與色彩
- 支援動態極光背景、專輯封面背景、自訂圖片（本機匯入、拖曳或剪貼簿貼上）及遠端圖片網址。
- 內建動態取色，可依目前播放歌曲封面、自訂背景圖片、預設配色或自訂色碼調整介面主題色。
- 提供深色與淺色外觀切換，並可個別調整背景模糊、亮度、對比度與暗部遮罩強度。

### 播放介面與逐字歌詞
- 提供大封面逐字歌詞介面，並保留切換回原生黑膠轉盤模式的選項。
- 支援 YRC 逐字歌詞進度同步，以及非當前歌詞柔焦顯示開關。

### 材質與效能選項
- 提供流暢優先、平衡（預設）與高畫質三種毛玻璃模式，並可細調模糊半徑、透明度與邊框顯著度。
- 內建效能模式，在維持底部播放列與歌單吸頂列毛玻璃效果的同時，降低清單與主頁捲動時的渲染負載。

### 外觀控制中心與語言
- 可透過頂部導覽列圖示或快捷鍵 `Ctrl + Shift + M` 開啟設定面板，支援設定檔 JSON 匯出／匯入與分區重設。
- 支援繁體中文、简体中文與 English 三種介面語言。

## 相容環境

- 網易雲音樂 PC 端 `>= 3.0.0`
- BetterNCM `>= 1.0.0`

> [!NOTE]
> 若同時安裝其他網易雲 v3 主題外掛，請於 BetterNCM 外掛管理中停用其他主題，避免樣式互相覆蓋。

## 安裝方式

### 透過 BetterNCM 插件商店
於 BetterNCM 插件商店搜尋 `MD3E Expressive Glass` 並安裝，完成後重新啟動網易雲音樂。

### 從原始碼建置
需要 Node.js 18 或以上版本：

```bash
git clone https://github.com/nicochanyo/betterncm-md3e-glass-theme.git
cd betterncm-md3e-glass-theme
node scripts/build.mjs
node scripts/verify.mjs
```

建置完成後會於 `dist/` 產生 `md3e-glass-theme.plugin`，將其放入 BetterNCM 的 `plugins` 目錄並重新啟動網易雲音樂即可。

## 問題回報與授權

- 更新紀錄：[UPDATELOG.md](UPDATELOG.md)
- 問題回報與建議：[GitHub Issues](https://github.com/nicochanyo/betterncm-md3e-glass-theme/issues)
- 授權條款：本專案依據 [GNU General Public License v3.0](LICENSE) 釋出。
