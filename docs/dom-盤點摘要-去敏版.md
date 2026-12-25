# 嘉義縣公文系統 DOM 盤點摘要（去敏版，可 commit）

盤點日期：2026-12-25
工具：校務快轉 v3.1.0 診斷功能
注意：原始擷取檔含文號與承辦人姓名，realtime 為公開 repo，原始檔不可 commit，本摘要已去除個資與文號。

## 編輯器頁（簽辦移植關鍵）

- 路徑：`/DocEditorHome`——與桃園版 EDMS 編輯器路徑完全相同，研判同廠商同一套文書編輯系統，移植難度大幅降低。
- 頂部選單：`ctl00_HeaderContent_RadMenu_Top`（RadMenu_Silk），項目含檔案、簽稿、檢視、簽核流程、傳送、意見。
- 主區分割：`ctl00_MainContent_RadSplitter1`，含 `RadPane_DocArea`、`RadPane_Editor`、`RadPane_Right`、`RadSlidingPane_Manage`。
- 文稿總管：`ctl00_MainContent_ucDoc_Manage_RadTreeView_Manage`（與桃園版 edms-main 操作的 RadTreeView_Manage 同名）。
- 公文預覽 iframe：`MainContent_EDOC_Area`（src: FKEditor/Editor_LIB_Viewer_di.aspx）。
- 簽辦欄位可見：便簽、檔號、擬辦方式、參考附件、內容、決行層級、保存年限；存查、傳送功能存在。
- 待補擷取：便簽新增按鈕、檔號/案次號輸入框、決行層級下拉、擬辦編輯器、會辦單位選擇、傳送按鈕的 id/class（本次擷取以可見文字為主，表單元件 id 尚未完整）。

## 首頁/清單框架（批次歸檔移植關鍵）

- 路徑：`/HOME/Home_Splitter.aspx`，三 iframe 框架：head（HOME_TOP.aspx）、left（HOME_LEFT.aspx）、main（SYS_MAIN.aspx）。
- 左側選單為 Infragistics UltraWebListbar（class: UltraWebListbar_Item_Content / _Detail），含檔案管理群組：檔案點收匣、立案編目匣、案卷著錄匣、檢調申請匣、檢調借出匣（各附筆數）。
- 與桃園 ODIS 清單頁結構不同，批次歸檔需重新對齊嘉義縣清單表格。
- 待補擷取：主辦/受會/決行清單頁（main iframe 內）的表格結構、表頭欄位、歸檔按鈕。

## 移植結論更新

1. 簽辦編輯器：同系統同路徑，桃園版 edms.js/edms-main.js 選擇器大概率直接適用，改網域與範本即可先試。
2. 批次歸檔：清單框架不同，需補擷取清單頁 DOM 後重新對齊，工時維持原估。
3. 下一步：補擷取編輯器表單元件與清單頁表格（去敏後），再進第二段範本層。
