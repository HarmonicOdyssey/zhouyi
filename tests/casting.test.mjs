import test from 'node:test';
import assert from 'node:assert/strict';
import { castHexagram, LINE_KINDS, COIN_FACES, lineLabel, formatHexagramDiagram } from '../lib/casting.js';

function rngFromBits(bits) {
  let cursor = 0;
  return (min, max) => {
    assert.equal(min, 0);
    assert.equal(max, 2);
    const bit = bits[cursor];
    if (bit === undefined) throw new Error('unexpected extra random draw');
    cursor += 1;
    return Number(bit);
  };
}

test('三钱约定：背为3，字为2；四象之和为6至9', () => {
  assert.deepEqual(COIN_FACES.YANG, { face: '背', polarity: '阳', value: 3 });
  assert.deepEqual(COIN_FACES.YIN, { face: '字', polarity: '阴', value: 2 });
  assert.deepEqual(
    Object.values(LINE_KINDS).map((k) => [k.value, k.name, k.alias, k.bit, k.nextBit, k.changing]),
    [
      [6, '老阴', '交', 0, 1, true],
      [7, '少阳', '单', 1, 1, false],
      [8, '少阴', '拆', 0, 0, false],
      [9, '老阳', '重', 1, 0, true],
    ],
  );
});

test('三字为老阴，一背二字为少阳，二背一字为少阴，三背为老阳', () => {
  // rng bit 1 选“字”，0 选“背”。每爻三枚，共用 18 次随机取值。
  const cases = [
    { bits: '111'.repeat(6), kind: '老阴', value: 6, original: '000000', changed: '111111' },
    { bits: '011'.repeat(6), kind: '少阳', value: 7, original: '111111', changed: null },
    { bits: '001'.repeat(6), kind: '少阴', value: 8, original: '000000', changed: null },
    { bits: '000'.repeat(6), kind: '老阳', value: 9, original: '111111', changed: '000000' },
  ];
  for (const item of cases) {
    let calls = 0;
    const draw = rngFromBits(item.bits);
    const cast = castHexagram({ randomInt: (a, b) => { calls += 1; return draw(a, b); } });
    assert.equal(calls, 18);
    assert.equal(cast.tosses.length, 6);
    for (const [index, toss] of cast.tosses.entries()) {
      assert.equal(toss.index, index);
      assert.equal(toss.position, index + 1);
      assert.equal(toss.kind, item.kind);
      assert.equal(toss.sum, item.value);
      assert.equal(toss.values.reduce((sum, value) => sum + value, 0), item.value);
    }
    assert.equal(cast.originalBits, item.original);
    assert.equal(cast.changedBits, item.changed);
  }
});

test('动爻与变卦：旧阳变阴、旧阴变阳，爻位自下而上', () => {
  // 初爻：两背一字 = 少阴(8)；二爻：三背 = 老阳(9)；三爻：三字 = 老阴(6)；
  // 四爻：一背二字 = 少阳(7)；五爻：三背 = 老阳(9)；上爻：一背二字 = 少阳(7)。
  // 0=背, 1=字。初爻需 0,0,1；二爻 0,0,0；三爻 1,1,1；四爻 0,1,1；五爻 0,0,0；上爻 0,1,1。
  const draws = [0, 0, 1, 0, 0, 0, 1, 1, 1, 0, 1, 1, 0, 0, 0, 0, 1, 1];
  const cast = castHexagram({ randomInt: rngFromBits(draws) });
  assert.equal(cast.originalBits, '010111');
  assert.equal(cast.changedBits, '001101');
  assert.deepEqual(cast.changingPositions, [1, 2, 4]);
  assert.deepEqual(cast.changingLines.map((l) => l.originalLabel), ['九二', '六三', '九五']);
  assert.deepEqual(cast.changingLines.map((l) => l.label), ['六二', '九三', '六五']);
  assert.deepEqual(cast.tosses.map((t) => t.kind), ['少阴', '老阳', '老阴', '少阳', '老阳', '少阳']);
  assert.deepEqual(cast.tosses.map((t) => t.lineLabel), ['初六', '九二', '六三', '九四', '九五', '上九']);
  assert.equal(cast.hasChangedHexagram, true);
});

test('六爻皆静时没有变卦', () => {
  // 每爻一背二字 = 少阳(7)，自下而上全阳，为乾卦。
  const cast = castHexagram({ randomInt: rngFromBits('011'.repeat(6)) });
  assert.equal(cast.originalBits, '111111');
  assert.equal(cast.changedBits, null);
  assert.equal(cast.hasChangedHexagram, false);
  assert.deepEqual(cast.changingPositions, []);
  assert.deepEqual(cast.changingLines, []);
});

test('爻题命名覆盖初、中、上爻与阴阳', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => lineLabel(1, i)), ['初九', '九二', '九三', '九四', '九五', '上九']);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => lineLabel(0, i)), ['初六', '六二', '六三', '六四', '六五', '上六']);
  assert.throws(() => lineLabel(1, 6), /0 到 5/);
});

test('随机源异常值会被拒绝', () => {
  assert.throws(() => castHexagram({ randomInt: () => 2 }), /必须返回 0 或 1/);
});

test('三钱各面概率无偏，动爻理论频率为四分之一', () => {
  // 使用固定种子的确定性 PRNG 生成 0/1，检验实现映射的统计性质而非密码学随机源质量。
  let state = 0x12345678;
  const randomInt = () => {
    // xorshift32，取最低位；只用于测试。
    state ^= state << 13; state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5; state >>>= 0;
    return state & 1;
  };
  let changingLines = 0;
  const counts = { 6: 0, 7: 0, 8: 0, 9: 0 };
  let backs = 0;
  for (let i = 0; i < 6000; i += 1) {
    const cast = castHexagram({ randomInt });
    for (const toss of cast.tosses) {
      counts[toss.sum] += 1;
      if (toss.changing) changingLines += 1;
      backs += toss.coins.filter((face) => face === '背').length;
    }
  }
  assert.ok(Math.abs(backs / (6000 * 18) - 0.5) < 0.02);
  for (const [value, expected] of [[6, 1 / 8], [7, 3 / 8], [8, 3 / 8], [9, 1 / 8]]) {
    assert.ok(Math.abs(counts[value] / 36000 - expected) < 0.015, `${value}: ${counts[value]}`);
  }
  assert.ok(Math.abs(changingLines / 36000 - 0.25) < 0.015);
});

test('文本卦象由上爻画到初爻并标注动爻', () => {
  const diagram = formatHexagramDiagram('100010', [0]);
  assert.equal(diagram.split('\n').length, 6);
  assert.match(diagram.split('\n')[5], /● 动/);
  assert.match(diagram.split('\n')[0], /━━━/);
  assert.throws(() => formatHexagramDiagram('abc'), /六位/);
});
