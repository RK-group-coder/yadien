import { createHash } from 'node:crypto';
import { badRequest } from '../common/errors';

/** Stable merge-field API. 金額 is the monthly fee, never a payment receipt. */
export const CONTRACT_FIELDS = [
  { key: '會員姓名', description: '本次簽署會員姓名' },
  { key: '會員電話', description: '名單電話' },
  { key: '方案名稱', description: '選定會籍方案' },
  { key: '合約週期', description: '綁約月數；無綁約時依方案條款' },
  { key: '合約金額', description: '成交月費（含已核准 TO），不是已付款金額' },
  { key: '合約總額', description: '成交月費 × 綁約月數，不含加購；無固定週期則不估算' },
  { key: '開始日期', description: '簽署當日，依分館時區' },
  { key: '結束日期', description: '固定週期最後一日' },
];

export function validateContractFields(text: string) {
  const remainder = text.replace(/\{\{([^{}]+)\}\}/g, (_, key: string) => {
    if (!CONTRACT_FIELDS.some(f => f.key === key.trim()))
      throw badRequest('UNKNOWN_CONTRACT_FIELD', `不支援的合約欄位：${key}`);
    return '';
  });
  if (remainder.includes('{{') || remainder.includes('}}'))
    throw badRequest('INVALID_CONTRACT_FIELD', '欄位格式應為 {{會員姓名}}。');
}

export function renderContract(input: {
  scope: string[]; versionId: string; version: number; title: string; body: string;
  name: string; phone: string; planName: string; months: number | null;
  price: string; total: string | null; start: string; end: string | null;
}) {
  const fields: Record<string, string> = {
    會員姓名: input.name, 會員電話: input.phone, 方案名稱: input.planName,
    合約週期: input.months ? `${input.months} 個月` : '無固定綁約週期，依方案條款',
    合約金額: `NT$ ${input.price} / 月`,
    合約總額: input.total ? `NT$ ${input.total}（月費合計，不含加購）` : '依實際使用月份計費',
    開始日期: input.start, 結束日期: input.end ?? '無固定到期日',
  };
  validateContractFields(input.title + '\n' + input.body);
  // Single-pass literal replacement: member data cannot introduce additional placeholders.
  const merge = (value: string) => value.replace(/\{\{([^{}]+)\}\}/g, (_, key: string) => fields[key.trim()]);
  const title = merge(input.title);
  const body = `本次簽約資料 · 條款第 ${input.version} 版\n${Object.entries(fields).map(([k, v]) => `${k}：${v}`).join('\n')}\n簽約不等同收款。\n\n${merge(input.body)}`;
  const digest = createHash('sha256').update(JSON.stringify([input.scope, input.versionId, title, body])).digest('hex');
  return { title, body, fields, digest, versionId: input.versionId, version: input.version };
}
