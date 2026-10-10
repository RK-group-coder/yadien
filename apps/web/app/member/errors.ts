import { ApiError } from './api';

const MESSAGES: Record<string, string> = {
  SESSION_FULL: '這堂課已額滿，換個時段試試看',
  NO_ENTITLEMENT: '你的方案不包含這類課程',
  QUOTA_EXHAUSTED: '本月這類課程的堂數已用完',
  INSUFFICIENT_CREDIT: '點數不足、已過期，或不適用這堂課',
  MEMBERSHIP_UNPAID: '本月方案尚未繳費，暫時無法用方案預約',
  MEMBERSHIP_NOT_IN_CONTRACT: '上課日不在合約期間內',
  MEMBERSHIP_INACTIVE: '方案目前不是有效狀態',
  MEMBERSHIP_NOT_FOUND: '找不到你的會員方案',
  BOOKING_NOT_OPEN: '這堂課還沒開放預約（不在可預約期間內）',
  SESSION_STARTED: '課程已經開始，無法預約',
  SESSION_CANCELLED: '這堂課已停課',
  SESSION_NOT_FOUND: '找不到這堂課，可能已下架',
  ALREADY_BOOKED: '你已經預約過這堂課了',
  IDEMPOTENCY_KEY_REUSED: '預約請求重複，請重新整理後再試',
  CANCEL_DEADLINE_PASSED: '已超過取消期限，無法取消',
  NOT_CANCELLABLE: '這筆預約已無法取消',
  BOOKING_NOT_FOUND: '找不到這筆預約',
  INVALID_PICKUP_TIME: '這個取餐時間已無法選擇，請重新挑選',
  MENU_ITEM_SOLD_OUT: '有品項剛剛售完，請調整訂單',
  MENU_ITEM_NOT_FOUND: '有品項已下架，菜單已更新',
  ORDER_NOT_CANCELLABLE: '這筆訂單已無法取消',
  ORDER_CANCEL_DEADLINE_PASSED: '餐點已開始製作，無法取消',
  ORDER_NOT_FOUND: '找不到這筆訂單',
  NOT_REDEEMABLE: '這筆預約已報到或已取消',
  SESSION_ALREADY_CANCELLED: '這堂課已經停課了',
  ORDER_STATUS_CONFLICT: '訂單狀態已變更，已重新整理',
  STAFF_AUTH_REQUIRED: '請以員工身分開啟此頁',
  STAFF_NOT_FOUND: '找不到這位員工',
  MEMBER_INACTIVE: '會員帳號已停權，請洽櫃台',
  MEMBER_NOT_FOUND: '找不到會員資料',
  MEMBER_AUTH_REQUIRED: '請先登入會員',
  TENANT_REQUIRED: '網址缺少品牌代碼',
  TENANT_NOT_FOUND: '找不到這個品牌，請確認網址',
  BRANCH_NOT_FOUND: '找不到這個分館，請確認網址',
  FORBIDDEN: '你的角色沒有這項權限，請洽店長',
  CONTRACT_VERSION_CONFLICT: '剛剛有人發布了新版本，已重新載入，請確認後再發布',
  CONTRACT_NOT_FOUND: '找不到這個合約版本',
  PASS_PLAN_NOT_FOUND: '找不到這個方案',
  INVALID_INPUT: '資料格式不正確',
  NETWORK: '網路連線失敗，請再試一次',
};

/** Traditional Chinese message for an API error code. */
export function errorMessage(e: unknown, ctx: { cancelDeadlineHours?: number } = {}): string {
  if (e instanceof ApiError) {
    if (e.code === 'CANCEL_DEADLINE_PASSED' && ctx.cancelDeadlineHours !== undefined) {
      return `已超過取消期限（課前 ${ctx.cancelDeadlineHours} 小時），無法取消`;
    }
    if (MESSAGES[e.code]) return MESSAGES[e.code];
    if (e.status >= 500) return '系統忙碌中，請稍後再試';
    return `發生錯誤（${e.code}）`;
  }
  return '發生未預期的錯誤，請再試一次';
}
