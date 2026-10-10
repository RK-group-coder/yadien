/**
 * Demo contract terms (範本). Placeholder wording for the seed only — the business must have its own
 * contract reviewed before real use; every title carries "（範本）" so the UI never passes it off as final.
 * Used by seed.ts, and by seed-contracts.ts to add terms to an existing dev database without wiping it.
 */
import type { PrismaClient } from '@prisma/client';

export interface PlanForContract {
  id: string;
  name: string;
  monthlyPrice: number | null;
  contractMonths: number | null;
  billingMode: 'RECURRING' | 'MANUAL';
}

export function generalRules(brand: string) {
  return {
    title: `${brand} 會員規章（範本）`,
    body: [
      '一、入場\n會員入場時應出示會員 App 的入場 QR Code，限本人使用，不得轉借他人。',
      '二、場館使用\n請穿著運動服裝與室內運動鞋；器材使用後請歸位並擦拭。場館內禁止飲酒及吸菸。',
      '三、個人物品\n貴重物品請自行保管或使用置物櫃，遺失恕不負責。',
      '四、健康聲明\n會員應確認自身健康狀況適合運動；如有心血管疾病、懷孕或近期手術等情形，請先告知教練。',
      '五、個人資料\n本館依個人資料保護法蒐集、處理及利用會員資料，僅用於會員服務與課程聯繫。',
      '六、規章修訂\n本規章修訂時將於 App 公告，修訂後的內容自公告日起適用。',
    ].join('\n\n'),
  };
}

export function planContract(brand: string, p: PlanForContract, cancelDeadlineHours = 12) {
  const price = p.monthlyPrice != null ? `NT$ ${p.monthlyPrice}` : '依方案公告';
  return {
    title: `${brand}「${p.name}」會員合約（範本）`,
    body: [
      `第一條　方案內容\n本方案月費 ${price}，權益以方案所列的每月課程堂數為準；當月未使用的堂數不累積至次月。`,
      p.contractMonths
        ? `第二條　合約期間\n本合約期間為 ${p.contractMonths} 個月，自簽約日起算。期滿未提出終止者，改為按月續約。`
        : '第二條　合約期間\n本方案無綁約期間，按月計費；會員得隨時申請終止，自次月起生效。',
      p.billingMode === 'RECURRING'
        ? '第三條　付款方式\n每月由會員綁定的信用卡自動扣款。扣款失敗時，本館將通知會員補繳。'
        : '第三條　付款方式\n會員應於每月到期日前至櫃台或線上繳納當月月費；未繳費期間無法使用方案堂數預約課程。',
      `第四條　預約與取消\n會員應於開課前 ${cancelDeadlineHours} 小時以前取消預約；逾時取消或未到課，該堂次視同已使用。`,
      '第五條　暫停\n會員因傷病、出國等事由，得檢附證明申請暫停，每次以 1 至 3 個月為限；暫停期間不計費，合約期間順延。',
      p.contractMonths
        ? '第六條　提前終止\n綁約期間內提前終止者，應支付相當於一個月月費的違約金；因搬遷、傷病等不可歸責於會員的事由終止者，免收違約金。'
        : '第六條　提前終止\n本方案無綁約，終止時無須支付違約金。',
      '第七條　其他\n本合約未盡事宜，依本館會員規章及中華民國相關法令辦理。',
    ].join('\n\n'),
  };
}

/** Publish v1 of the general rules and of each plan's contract. Returns planId → version id. */
export async function seedContracts(prisma: PrismaClient, tenantId: string, staffId: string, brand: string, plans: PlanForContract[]) {
  await prisma.contractVersion.create({ data: { tenantId, passPlanId: null, version: 1, publishedById: staffId, ...generalRules(brand) } });
  const ids = new Map<string, string>();
  for (const p of plans) {
    const v = await prisma.contractVersion.create({ data: { tenantId, passPlanId: p.id, version: 1, publishedById: staffId, ...planContract(brand, p) } });
    ids.set(p.id, v.id);
  }
  return ids;
}
