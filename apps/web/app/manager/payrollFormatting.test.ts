import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payrollCsvCell, payrollRateValue, shiftPayrollMonth } from './payrollFormatting';

test('payroll month navigation crosses year boundaries without local timezone shifts', () => {
  assert.equal(shiftPayrollMonth('2026-01', -1), '2025-12');
  assert.equal(shiftPayrollMonth('2026-12', 1), '2027-01');
  assert.equal(shiftPayrollMonth('2026-10', -24), '2024-10');
});
test('payroll CSV quotes cells and neutralizes spreadsheet formulas', () => {
  assert.equal(payrollCsvCell('王教練'), '"王教練"');
  assert.equal(payrollCsvCell('a,"b"'), '"a,""b"""');
  for (const value of ['=1+1', '+CMD()', '-2+3', '@SUM(A1)', '\t=1+1', '\r=1+1', '  =1+1']) {
    assert.equal(payrollCsvCell(value), `"'${value}"`);
  }
  assert.equal(payrollCsvCell(5000), '"5000"');
});
test('payroll rates require explicit whole nonnegative NT dollar amounts', () => {
  assert.equal(payrollRateValue('0'), 0);
  assert.equal(payrollRateValue('1200'), 1200);
  for (const value of ['', ' ', '-1', '1.5', '+1', '1e3', 'Infinity', '9007199254740992']) assert.equal(payrollRateValue(value), null);
});
