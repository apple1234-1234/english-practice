# English Supply Detective｜Google 試算表自動同步＋教師 Gemini AI

> 以 `apple1234-1234/english-practice` 現有介面與功能為基礎，將雲端資料儲存從 Supabase 改為 **Google 試算表 + Google Apps Script**。此檔案是可部署程式，**尚未連接你的 Google 帳號／試算表，也尚未上傳到線上 GitHub**。

## 功能（已寫入程式）

- 學生按 Start：8 題文具／顏色／綜合聽力，不提前顯示答案；分層提示、最多 3 題弱點複習。
- 本機匿名學習紀錄仍可查看與匯出，並可在沒有網路時完成基本遊戲。
- **自動收集（須設定後才會運作）**：學校及家長同意後，在首頁勾選並填入班級代碼。每次完成任務，`/api/submit-session` 透過 Vercel 代理寫入 Google 試算表；離線暫存待同步。
- **教師後台**：輸入教師存取碼，按「讀取雲端班級統計」由 Vercel 呼叫 Apps Script 回傳匿名彙總；可看類別首次答對率、複習成效、常錯詞彙，原本的手動匯入功能仍保留。
- **Gemini AI**：沿用原本 `/api/teacher-advice`，只傳匿名**彙總**做教學建議；需設定 `GEMINI_API_KEY`。
- 題目內建 JS，**不需外部 questions.json**；可保留 README 和動畫 CLD（`cld.svg`）。

## 一、上傳 GitHub（只需一次）

1. 下載 ZIP 後**解壓縮**，打開資料夾。
2. 到 https://github.com/apple1234-1234/english-practice ，將解壓後的 `index.html`、`app.js`、`style.css`、`cld.svg`、`README.md`、`api/`、`lib/`、`gas/` 等完整檔案上傳，並**取代舊版**。保留子資料夾路徑，不能只上傳 ZIP。
3. 如果你不熟悉資料夾上傳，可用 VS Code / Antigravity 透過 Git Commit + Push，或在 GitHub 逐一上傳路徑正確的檔案。
4. 上傳完成後，Vercel 應該連接這個 Repository 的 `main` 分支。

## 二、建立 Google 試算表

1. 前往 https://sheets.new ，建立新試算表，名稱可以是「英文文具小偵探－匿名學習紀錄」。
2. **不要公開共用試算表。** 只讓有權限的老師存取。
3. 從試算表網址複製 Sheet ID：`https://docs.google.com/spreadsheets/d/【這段就是 SHEET_ID】/edit`。
4. 點 **擴充功能 → Apps Script**，進入 Google Apps Script 編輯器。
5. 把 ZIP 中 `gas/Code.gs` 的**完整程式碼**複製、貼到編輯器的 `Code.gs`，並儲存。

## 三、設定 Apps Script 的 Script Properties

在 Apps Script 左側 **專案設定（齒輪圖示）→ Script Properties（指令碼屬性）→ Add script property**，新增三組：

| Property | Value |
|---|---|
| `SHEET_ID` | 上一步複製的試算表 ID |
| `APP_SHARED_SECRET` | 自行建立一段**隨機、至少 32 字元**的高強度祕密（例如使用密碼管理工具產生） |
| `CLASSROOM_ID` | 例如 `grade3`（只允許英文字母、數字、`_`、`-`） |

`APP_SHARED_SECRET` 不可放進網頁前端，也不可放到公開 GitHub；之後 Vercel 的 `APPS_SCRIPT_TOKEN` 要設定**完全相同**的值。

## 四、將 Apps Script 部署成 Web App

1. 在 Apps Script 右上角點 **Deploy → New deployment（部署 → 新部署）**。
2. 選齒輪 → **Web app（網頁應用程式）**。
3. **Execute as（執行身分）**：`Me（我）`。
4. **Who has access（可存取者）**：`Anyone（任何人）`，因為 Vercel 後端需要從網站呼叫它。若學校 Google 帳號無此選項，需遵守學校管理設定，不要繞過政策。
5. 點 **Deploy** 並完成 Google 授權，複製 `https://script.google.com/macros/s/.../exec` 網址。只使用 `/exec`，不要使用 `/dev`。
6. 程式會在**第一次成功寫入**時自動建立工作表 `learning_sessions` 與標題列。

**安全提醒**：雖然 Apps Script 的 Web App 設為 Anyone，程式會檢查後端祕密 token，但這仍不是完整的使用者認證；部署網址若外洩仍可能被惡意發送大量錯誤請求。正式蒐集兒童資料前，請先獲得同意，並測試配額、存取管理、保留及刪除流程。試算表**不需要**設為公開。

## 五、設定 Vercel 的環境變數

1. 到 https://vercel.com/dashboard → 選取**部署 `english-practice` 的專案**（不要選另一個英文 App）。
2. 進入 **Settings → Environment Variables**（注意：不是 `Environments`）。
3. 新增以下變數，選擇 **Production**：

| Key | Value |
|---|---|
| `APPS_SCRIPT_URL` | 上一步取得的 `/exec` 網址 |
| `APPS_SCRIPT_TOKEN` | 與 Google Script Properties 的 `APP_SHARED_SECRET` 相同 |
| `CLASSROOM_ID` | 與 Script Properties 相同，例如 `grade3` |
| `CLASSROOM_CODE` | 自訂 8–48 字元的英數字／底線／短線代碼，提供給授權的學生裝置 |
| `TEACHER_ACCESS_CODE` | 自訂至少 12 字元教師密碼，僅教師知道 |
| `GEMINI_API_KEY` | 如要使用 AI 教學建議，填入 Google AI Studio 金鑰 |
| `GEMINI_MODEL` | 選填，例如 `gemini-2.5-flash` |

**不要填寫或上傳真的密碼到 README、GitHub、聊天室或前端 HTML**。新增／修改環境變數後，到 **Deployments** 重新部署最新 Commit。

## 六、測試兩台裝置自動收集

1. 教師先在自己的測試裝置打開已部署網站，確認**沒有勾選同意**時，完成任務不會寫入試算表。
2. 同意後，在裝置 A／B 填上同一個班級代碼，各玩完一輪（8 題）。完成頁、首頁都可看同步狀態。
3. 打開 Google 試算表，應出現 `learning_sessions` 工作表，**每次完成任務一筆**（不代表一人一筆）。
4. 打開網站的教師後台 → 輸入 `TEACHER_ACCESS_CODE` → 按「☁️ 讀取雲端班級統計」。確認顯示「雲端 2 次任務」以上。
5. 選擇 Gemini AI 產生建議時，只有**統計彙總**送至 Google Gemini；沒有設定金鑰會明確報錯，不會顯示假的 AI 結果。
6. 測試把網路斷開並完成遊戲，恢復網路後刷新頁面，確認待同步項目可再傳一次且不會因相同 `session_id` 重複新增。

### Vercel 查錯指南

| 看到錯誤 | 可能原因／下一步 |
|---|---|
| `HTTP 404 /api/submit-session` | Vercel 沒部署 `api/`，檢查 GitHub 專案結構、Root Directory、Deployments |
| `503 雲端同步尚未完成設定` | 檢查 `APPS_SCRIPT_URL`、`APPS_SCRIPT_TOKEN` 和班級代碼 |
| `班級代碼不正確` | 對比 Vercel `CLASSROOM_CODE` 與裝置上輸入 |
| `無法同步試算表` | 檢查 Apps Script `/exec` 網址、部署權限、Script Properties、執行記錄（Executions）與 Vercel Functions Logs |
| `Apps Script 沒有回傳 JSON` | 可能變成 Google 登入頁、腳本部署權限不符，或網址使用 `/dev` |
| 教師端顯示「教師存取碼不正確」 | 對比 Vercel `TEACHER_ACCESS_CODE` 是否為 Production 設定 |
| AI 教學建議不可用 | 檢查 Vercel `GEMINI_API_KEY` 與 `api/teacher-advice.js` |

## 七、隱私、限制、CLD 與 Skill

- 同步的僅有**隨機任務 ID、作答總數、首次答對／協助後答對、複習題數、文具／顏色／綜合首次答對率及常錯詞彙統計**。不傳姓名、座號、email、錄音或逐字稿；Google／Vercel 服務提供者可能仍保留基本技術日誌。
- 同步設定是裝置選擇，**不是正式家長同意書**。若用於真實學生，須確認學校／家長授權與資料保存政策。學生可以停止未來上傳，但已傳到試算表的資料不會自動刪除；由教師按學校規範管理。
- Google 試算表教師統計預設以**最近 3000 次任務**計算，上限超過時會顯示部分資料；不是學生人數，不能當作學生數。
- `CLASSROOM_CODE` 不是教師登入密碼；`TEACHER_ACCESS_CODE` 目前是共享密碼。公開用於真實學生前應增加教師身分驗證、濫用防護、資料保留期限及刪除機制。
- CLD：R1 成功循環；R2 挫折循環；B1 鷹架提示平衡循環；是設計假設而非實證因果結論。
- GitHub Skill 改為 **Anthropic Frontend Design**（因為已不再使用 Supabase/Postgres）：`https://github.com/anthropics/skills/tree/main/skills/frontend-design`，放在 `.agents/skills/frontend-design/SKILL.md`，供 Antigravity 改善 UI/UX。它不是雲端儲存 API，本版資料同步是由程式實作。

## 八、程式架構

```text
english-practice/
├─ index.html                 # 學生遊戲、教師後台
├─ style.css
├─ app.js                     # 遊戲＋本機資料＋同意後自動同步
├─ cld.svg                    # 動態因果循環圖
├─ api/
│  ├─ submit-session.js       # 收到學生匿名統計 → Apps Script 寫入
│  ├─ class-summary.js        # 教師密碼驗證 → Apps Script 讀統計
│  └─ teacher-advice.js       # 教師密碼驗證 → Gemini 教學建議
├─ lib/cloud.js               # 資料驗證及安全的 Apps Script 伺服器呼叫
├─ gas/Code.gs                # 貼到 Google Apps Script 的程式
├─ .env.example               # 只有範例，絕不放真密碼
└─ .agents/skills/frontend-design/ # GitHub Skill 開發指引
```

所有 `.js` 使用原生 JavaScript，不需要 `npm install` 才能在 Vercel 使用（Vercel 需要啟用 Node.js Functions）。
