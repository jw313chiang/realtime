/**
 * 校務快轉 v4.1 流程導向三大區塊（處理中／工具箱／設定與狀態）、
 * 頂部狀態列與手動任務入口純邏輯模組（純本機離線、零外部依賴）
 *
 * 職責：
 *   1. 辨識目前公文系統頁面類型（主辦／受會／會核／決行公文頁／公文編輯器），
 *      辨識不到一律回傳「未辨識頁面」不亂猜；決行頁附帶待歸檔件數。
 *   2. 流程導向自動判斷：依頁面徽章決定「處理中」主區塊應展開的對應工作區
 *      （主辦→簽辦、受會→主任會辦、決行→批示＋批次歸檔、編輯器→步驟與範本、未辨識→提示＋手動入口）。
 *   3. 管理四任務手動覆寫（我要簽辦／我要歸檔／貼校網／查批示）、「自動流程」與「全部顯示」舊版面偏好。
 *   4. 只收合，絕不刪除任何既有功能。
 */

export const STORAGE_KEY_TASK_HOME_PREFS = 'nspsTaskHomePrefs';
export const STORAGE_KEY_ACTIVE_PAGE_STATE = 'nspsActiveDocPageState';

export const TASK_MODES = Object.freeze([
  Object.freeze({ id: 'sign', label: '我要簽辦', icon: '✍️', desc: '管理與套用簽辦範本、主任會辦意見與個人檔號' }),
  Object.freeze({ id: 'archive', label: '我要歸檔', icon: '📦', desc: '檢視決行待歸檔件數、批示快取管理與批次歸檔引導' }),
  Object.freeze({ id: 'bulletin', label: '貼校網', icon: '📢', desc: '擷取公文／網頁、下載附件、WCAG 檢測與預填公佈欄' }),
  Object.freeze({ id: 'opinions', label: '查批示', icon: '🔍', desc: '檢視本機已快取之決行公文各級簽辦批示摘要' })
]);

const VALID_MODES = new Set(['auto', 'all', ...TASK_MODES.map((m) => m.id)]);

/**
 * 正規化任務導向與流程模式偏好（存於 chrome.storage.local）
 * 預設為 'auto'（依目前頁面自動展開對應流程區塊）；可手動覆寫為四任務或 'all'（全部顯示舊版面）。
 * @param {Record<string, any>} [raw]
 * @returns {{ mode: 'auto' | 'all' | 'sign' | 'archive' | 'bulletin' | 'opinions' }}
 */
export function normalizeTaskHomePrefs(raw) {
  const m = String(raw?.mode || 'auto').trim();
  return {
    mode: VALID_MODES.has(m) ? m : 'auto'
  };
}

/**
 * 依目前公文系統頁面狀態（去敏 pathname 與待歸檔件數）產出頂部狀態列徽章資訊。
 * 嚴格對照嘉義縣公文系統路徑，辨識不到一律回傳「未辨識頁面」絕不亂猜。
 * @param {{ pathname?: string, pendingArchiveCount?: number | null, updatedAt?: number }} [pageState]
 * @returns {{ key: string, label: string, badgeText: string, pendingArchiveCount: number | null, recognized: boolean }}
 */
export function detectPageBadgeInfo(pageState = null) {
  const pathname = String(pageState?.pathname || '').split(/[?#]/)[0].trim();
  const rawCount = pageState?.pendingArchiveCount;
  const count =
    typeof rawCount === 'number' && Number.isFinite(rawCount) && rawCount >= 0
      ? Math.floor(rawCount)
      : null;

  if (!pathname) {
    return {
      key: 'unknown',
      label: '未辨識頁面',
      badgeText: '未辨識頁面',
      pendingArchiveCount: null,
      recognized: false
    };
  }

  if (/(?:^|\/)USER_LIST_WORK_Commit\.aspx$/i.test(pathname)) {
    const suffix = count !== null ? `（待歸檔 ${count} 件）` : '';
    return {
      key: 'commit',
      label: '決行公文頁',
      badgeText: `決行公文頁${suffix}`,
      pendingArchiveCount: count,
      recognized: true
    };
  }

  if (/(?:^|\/)USER_LIST_WORK_Support\.aspx$/i.test(pathname)) {
    return {
      key: 'support',
      label: '受會公文頁',
      badgeText: '受會公文頁',
      pendingArchiveCount: null,
      recognized: true
    };
  }

  if (/(?:^|\/)USER_LIST_WORK_(?:Work|Main|Owner|User)\.aspx$/i.test(pathname)) {
    return {
      key: 'work',
      label: '主辦公文頁',
      badgeText: '主辦公文頁',
      pendingArchiveCount: null,
      recognized: true
    };
  }

  if (/(?:^|\/)USER_LIST_WORK_(?:Verify|Check|Approve|Audit|Countersign)\.aspx$/i.test(pathname)) {
    return {
      key: 'verify',
      label: '會核公文頁',
      badgeText: '會核公文頁',
      pendingArchiveCount: null,
      recognized: true
    };
  }

  if (/(?:^|\/)DocEditorHome(?:$|\/)/i.test(pathname)) {
    return {
      key: 'editor',
      label: '公文編輯器',
      badgeText: '公文編輯器',
      pendingArchiveCount: null,
      recognized: true
    };
  }

  return {
    key: 'unknown',
    label: '未辨識頁面',
    badgeText: '未辨識頁面',
    pendingArchiveCount: null,
    recognized: false
  };
}

/**
 * 依目前頁面辨識結果，決定「處理中（主區塊）」應自動展開的流程情境與提示內容
 * @param {{ key?: string, badgeText?: string, pendingArchiveCount?: number | null, recognized?: boolean }} pageInfo
 */
export function resolveAutoFlowContext(pageInfo = null) {
  const info = pageInfo && typeof pageInfo === 'object' ? pageInfo : detectPageBadgeInfo(null);
  switch (info.key) {
    case 'work':
      return {
        flowKey: 'work_sign',
        effectiveMode: 'sign',
        title: '主辦公文｜簽辦入口',
        subtitle: '四情境白話範本、主旨關鍵字推薦與個人檔號帶入（只填不送）。',
        highlights: ['於清單列點「簽辦」開啟編輯器自動帶出推薦範本', '可於下方管理自訂簽辦範本與檔號對照']
      };
    case 'support':
      return {
        flowKey: 'support_director',
        effectiveMode: 'sign',
        title: '受會公文｜主任會辦',
        subtitle: '內建 6 項白話主任常用意見（會辦／核稿兩組），於受會頁點「會辦」即帶出（只填不送）。',
        highlights: ['會辦組：同意辦理、請依規定辦理、請會相關處室', '核稿組：如擬、陳核後辦理、存查（可自訂增刪）']
      };
    case 'commit': {
      const countText =
        typeof info.pendingArchiveCount === 'number'
          ? `目前偵測待歸檔 ${info.pendingArchiveCount} 件。`
          : '請於決行公文頁點擊頂部「📦 批次歸檔」開啟核對視窗。';
      return {
        flowKey: 'commit_archive',
        effectiveMode: 'archive',
        title: '決行公文｜批示意見與批次歸檔',
        subtitle: `${countText}支援背景預讀批示與「只勾如擬」嚴格比對，維持三道安全機制。`,
        highlights: ['預設全不勾選、送出前二次確認列文號、待確認絕不自動重送', '下方可檢視或清除本機批示快取（上限 200 筆、30 天過期）']
      };
    }
    case 'editor':
      return {
        flowKey: 'editor_steps',
        effectiveMode: 'sign',
        title: '公文編輯器｜步驟進度與範本填入',
        subtitle: '官方流程：簽 → 繕打 → 儲存 → 傳送 → 憑證 PIN → 確定（只填不送、PIN 永遠手動）。',
        highlights: ['左下角「✍ 簽辦範本」可填入擬辦／便簽與主任會辦意見', '內建 5 項例外引導卡（取回／取消決行／檔號修正／退件／查詢）']
      };
    case 'verify':
      return {
        flowKey: 'verify_sign',
        effectiveMode: 'sign',
        title: '會核公文｜核稿與簽辦輔助',
        subtitle: '可開啟公文編輯頁使用簽辦或主任核稿範本（只填不送）。',
        highlights: ['維持不自動傳送、不碰憑證 PIN 安全邊界']
      };
    default:
      return {
        flowKey: 'unrecognized',
        effectiveMode: 'unrecognized',
        title: '未辨識頁面',
        subtitle: '目前未偵測到嘉義縣公文頁面（主辦／受會／會核／決行／編輯器），請點上方手動任務入口切換，系統不亂猜。',
        highlights: ['若要整理一般網頁貼校網，請點「📢 貼校網」或展開下方「🧰 工具箱」']
      };
  }
}

/**
 * 依據使用者偏好模式（auto / all / 四任務手動覆寫）與目前頁面狀態，
 * 統一計算三大區塊（處理中／工具箱／設定與狀態）與既有區塊的展開／收合狀態。
 * @param {'auto' | 'all' | 'sign' | 'archive' | 'bulletin' | 'opinions'} mode
 * @param {{ key?: string, badgeText?: string, pendingArchiveCount?: number | null, recognized?: boolean }} [pageInfo]
 */
export function getTaskVisibilityMap(mode = 'auto', pageInfo = null) {
  const m = VALID_MODES.has(mode) ? mode : 'auto';
  const autoFlow = resolveAutoFlowContext(pageInfo);
  const resolvedMode = m === 'auto' ? autoFlow.effectiveMode : m;

  if (resolvedMode === 'all') {
    return {
      requestedMode: m,
      mode: 'all',
      isAuto: false,
      flowContext: autoFlow,
      showFlowActiveCard: false,
      toolboxDefaultOpen: false,
      settingsDefaultOpen: false,
      showCaptureTools: true,
      showLegacyTabs: true,
      showArchivePanel: true,
      showOpinionsPanel: true,
      activeLegacyTab: null
    };
  }

  if (resolvedMode === 'sign') {
    return {
      requestedMode: m,
      mode: 'sign',
      isAuto: m === 'auto',
      flowContext: autoFlow,
      showFlowActiveCard: true,
      toolboxDefaultOpen: false,
      settingsDefaultOpen: false,
      showCaptureTools: false,
      showLegacyTabs: true,
      showArchivePanel: false,
      showOpinionsPanel: false,
      activeLegacyTab: 'sign'
    };
  }

  if (resolvedMode === 'archive') {
    return {
      requestedMode: m,
      mode: 'archive',
      isAuto: m === 'auto',
      flowContext: autoFlow,
      showFlowActiveCard: true,
      toolboxDefaultOpen: false,
      settingsDefaultOpen: false,
      showCaptureTools: false,
      showLegacyTabs: false,
      showArchivePanel: true,
      showOpinionsPanel: true,
      activeLegacyTab: null
    };
  }

  if (resolvedMode === 'bulletin') {
    return {
      requestedMode: m,
      mode: 'bulletin',
      isAuto: m === 'auto',
      flowContext: autoFlow,
      showFlowActiveCard: true,
      toolboxDefaultOpen: false,
      settingsDefaultOpen: false,
      showCaptureTools: true,
      showLegacyTabs: true,
      showArchivePanel: false,
      showOpinionsPanel: false,
      activeLegacyTab: 'bulletin'
    };
  }

  if (resolvedMode === 'opinions') {
    return {
      requestedMode: m,
      mode: 'opinions',
      isAuto: m === 'auto',
      flowContext: autoFlow,
      showFlowActiveCard: true,
      toolboxDefaultOpen: false,
      settingsDefaultOpen: false,
      showCaptureTools: false,
      showLegacyTabs: false,
      showArchivePanel: false,
      showOpinionsPanel: true,
      activeLegacyTab: null
    };
  }

  // unrecognized（auto 模式下辨識不到頁面：不亂猜，只顯示未辨識提示與手動入口，其餘收合）
  return {
    requestedMode: m,
    mode: 'unrecognized',
    isAuto: true,
    flowContext: autoFlow,
    showFlowActiveCard: true,
    toolboxDefaultOpen: false,
    settingsDefaultOpen: false,
    showCaptureTools: false,
    showLegacyTabs: false,
    showArchivePanel: false,
    showOpinionsPanel: false,
    activeLegacyTab: null
  };
}
