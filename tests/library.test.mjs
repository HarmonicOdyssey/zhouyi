import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLibrary, loadLibrary, resolveReading } from '../lib/library.js';
import { castHexagram } from '../lib/casting.js';

const raw = JSON.parse(readFileSync(new URL('../data/hexagrams.json', import.meta.url), 'utf8'));
const library = loadLibrary();

test('离线文本库含完整的 64 卦、384 条爻辞及乾坤用九/用六', () => {
  assert.equal(library.hexagrams.length, 64);
  assert.equal(library.hexagrams.reduce((n, h) => n + h.lines.length, 0), 384);
  assert.deepEqual(library.hexagrams.filter((h) => h.yong).map((h) => [h.number, h.yong.label]), [[1, '用九'], [2, '用六']]);
  assert.equal(library.hexagrams[0].fullName, '乾为天');
  assert.equal(library.hexagrams[63].fullName, '火水未济');
});

test('每卦编号、卦名、六位二进制唯一且与上下经卦一致', () => {
  const numbers = new Set();
  const binaries = new Set();
  for (const [index, h] of library.hexagrams.entries()) {
    assert.equal(h.number, index + 1);
    assert.match(h.binary, /^[01]{6}$/);
    assert.equal(h.name.length >= 1 && h.name.length <= 3, true);
    numbers.add(h.number);
    binaries.add(h.binary);
    assert.ok(['乾', '兑', '离', '震', '巽', '坎', '艮', '坤'].includes(h.upperTrigram));
    assert.ok(['乾', '兑', '离', '震', '巽', '坎', '艮', '坤'].includes(h.lowerTrigram));
  }
  assert.equal(numbers.size, 64);
  assert.equal(binaries.size, 64);
});

test('二进制索引符合文王卦序的关键样本', () => {
  const cases = [
    [1, '111111', '乾为天'],
    [2, '000000', '坤为地'],
    [3, '100010', '水雷屯'],
    [4, '010001', '山水蒙'],
    [29, '010010', '坎为水'],
    [30, '101101', '离为火'],
    [63, '101010', '水火既济'],
    [64, '010101', '火水未济'],
    [44, '011111', '天风姤'],
  ];
  for (const [number, binary, fullName] of cases) {
    const h = library.get(number);
    assert.equal(h.binary, binary);
    assert.equal(h.fullName, fullName);
    assert.equal(library.findByBinary(binary), h);
  }
});

test('静态文本为简体白话且不含其他术数资料', () => {
  const forbidden = /天干地支|五行|六亲|纳甲|世应|六神|神煞|卦身|互卦|错卦|综卦|梅花易数|八字|星座|生克|旺衰|用神|忌神/;
  for (const h of library.hexagrams) {
    assert.ok(h.judgment.length >= 10 && h.judgment.length <= 180, `卦辞长度 ${h.number}: ${h.judgment.length}`);
    assert.ok(!forbidden.test(h.judgment), `第 ${h.number} 卦卦辞含禁用词`);
    for (const [i, line] of h.lines.entries()) {
      assert.ok(line.text.length >= 8 && line.text.length <= 180, `第 ${h.number} 卦第 ${i + 1} 爻长度 ${line.text.length}`);
      assert.ok(!/[\r\n]/.test(line.text), `第 ${h.number} 卦第 ${i + 1} 爻含换行`);
      assert.ok(!forbidden.test(line.text), `第 ${h.number} 卦第 ${i + 1} 爻含禁用词`);
    }
  }
});

test('关键卦象的白话释义能体现经文核心', () => {
  const qian = library.get(1);
  assert.match(qian.lines[0].text, /潜藏|潜伏/);
  assert.match(qian.lines[0].text, /不要|不宜|不可/);
  assert.match(qian.lines[5].text, /过头|过度|极点|物极必反|自满/);
  assert.match(qian.yong.text, /首|先/);
  const kun = library.get(2);
  assert.match(kun.lines[0].text, /霜/);
  assert.match(kun.lines[0].text, /冰/);
  assert.match(kun.yong.text, /长久|久远|长期/);
  assert.match(kun.yong.text, /正/);
  assert.match(library.get(3).lines[0].text, /建侯|封邦|侯/);
  assert.match(library.get(64).judgment, /未|没有/);
});

test('resolveReading 把本卦、变卦二进制映射到文本对象', () => {
  const allMoving = castHexagram({ randomInt: () => 0 });
  const allMovingReading = resolveReading(allMoving, library);
  assert.equal(allMovingReading.original.number, 1);
  assert.equal(allMovingReading.changed.number, 2);
  assert.deepEqual(allMovingReading.changingPositions, [0, 1, 2, 3, 4, 5]);

  let cursor = 0;
  const noChangeCast = castHexagram({ randomInt: () => [0, 1, 1][cursor++ % 3] });
  assert.equal(noChangeCast.originalBits, '111111');
  assert.equal(noChangeCast.changedBits, null);
  const still = resolveReading(noChangeCast, library);
  assert.equal(still.original.number, 1);
  assert.equal(still.changed, null);
  assert.deepEqual(still.changingPositions, []);
});

test('静态数据校验拒绝缺卦、重卦、空文本和错误爻数', () => {
  const clone = () => JSON.parse(JSON.stringify(raw));
  let bad = clone(); bad.hexagrams.pop();
  assert.throws(() => createLibrary(bad), /应有 64 卦/);
  bad = clone(); bad.hexagrams[3].binary = bad.hexagrams[2].binary;
  assert.throws(() => createLibrary(bad), /binary .* 重复/);
  bad = clone(); bad.hexagrams[10].judgment = '   ';
  assert.throws(() => createLibrary(bad), /judgment/);
  bad = clone(); bad.hexagrams[10].lines.pop();
  assert.throws(() => createLibrary(bad), /6 条爻辞/);
  bad = clone(); bad.hexagrams[0].yong = undefined;
  assert.throws(() => createLibrary(bad), /缺少用九/);
  bad = clone(); bad.hexagrams[8].yong = { label: '用九', text: '不应存在' };
  assert.throws(() => createLibrary(bad), /仅乾、坤/);
});
