import { randomInt as secureRandomInt } from 'node:crypto';

/** 铜钱两面：背为阳记 3，字为阴记 2。 */
export const COIN_FACES = Object.freeze({
  YANG: Object.freeze({ face: '背', polarity: '阳', value: 3 }),
  YIN: Object.freeze({ face: '字', polarity: '阴', value: 2 }),
});

/** 三钱之和对应的四象。bit 是本爻阴阳，nextBit 是动爻变化后的阴阳。 */
export const LINE_KINDS = Object.freeze({
  6: Object.freeze({
    value: 6, name: '老阴', alias: '交', bit: 0, nextBit: 1, changing: true,
    movement: '阴爻动而变阳', yinYang: '阴', mark: '×',
  }),
  7: Object.freeze({
    value: 7, name: '少阳', alias: '单', bit: 1, nextBit: 1, changing: false,
    movement: '阳爻不变', yinYang: '阳', mark: '',
  }),
  8: Object.freeze({
    value: 8, name: '少阴', alias: '拆', bit: 0, nextBit: 0, changing: false,
    movement: '阴爻不变', yinYang: '阴', mark: '',
  }),
  9: Object.freeze({
    value: 9, name: '老阳', alias: '重', bit: 1, nextBit: 0, changing: true,
    movement: '阳爻动而变阴', yinYang: '阳', mark: '○',
  }),
});

export const POSITION_LABELS = Object.freeze(['初爻', '二爻', '三爻', '四爻', '五爻', '上爻']);
export const METHOD = '三枚铜钱摇卦';
export const CONVENTION = '背为阳记3，字为阴记2；三枚相加得6、7、8、9；从初爻到上爻自下而上摇六次。';

const CHINESE_NUMERALS = ['初', '二', '三', '四', '五', '上'];

/**
 * 按爻位与阴阳返回传统爻题，例如“初九”“六二”“上六”。
 * @param {0 | 1 | boolean} bit 0 为阴、1 为阳。
 * @param {number} index 0 为初爻，5 为上爻。
 */
export function lineLabel(bit, index) {
  if (!Number.isInteger(index) || index < 0 || index > 5) {
    throw new RangeError(`爻位索引必须在 0 到 5 之间，收到 ${String(index)}`);
  }
  const nineOrSix = bit === 1 || bit === true ? '九' : '六';
  return index === 0 || index === 5
    ? `${CHINESE_NUMERALS[index]}${nineOrSix}`
    : `${nineOrSix}${CHINESE_NUMERALS[index]}`;
}

/**
 * 执行一次完整的铜钱摇卦。每爻独立投三枚，共六爻，自下而上生成。
 * @param {{ randomInt?: (min: number, max: number) => number }} [options]
 */
export function castHexagram(options = {}) {
  const randomInt = options.randomInt ?? secureRandomInt;
  if (typeof randomInt !== 'function') throw new TypeError('randomInt 必须是函数');

  const tosses = [];
  for (let index = 0; index < 6; index += 1) {
    const coins = [];
    const values = [];
    for (let coin = 0; coin < 3; coin += 1) {
      const pick = randomInt(0, 2);
      if (pick !== 0 && pick !== 1) throw new RangeError(`randomInt(0, 2) 必须返回 0 或 1，收到 ${String(pick)}`);
      const face = pick === 0 ? COIN_FACES.YANG : COIN_FACES.YIN;
      coins.push(face.face);
      values.push(face.value);
    }
    const sum = values[0] + values[1] + values[2];
    const kind = LINE_KINDS[sum];
    tosses.push({
      index,
      position: index + 1,
      positionLabel: POSITION_LABELS[index],
      coins,
      values,
      sum,
      kind: kind.name,
      alias: kind.alias,
      yinYang: kind.yinYang,
      movement: kind.movement,
      mark: kind.mark,
      bit: kind.bit,
      nextBit: kind.nextBit,
      changing: kind.changing,
      lineLabel: lineLabel(kind.bit, index),
    });
  }

  const originalBits = tosses.map((toss) => String(toss.bit)).join('');
  const changingPositions = tosses.filter((toss) => toss.changing).map((toss) => toss.index);
  const changedBits = changingPositions.length === 0
    ? null
    : tosses.map((toss) => String(toss.nextBit)).join('');
  const changingLines = changingPositions.map((index) => {
    const toss = tosses[index];
    return {
      index,
      position: index + 1,
      label: lineLabel(toss.nextBit, index),
      originalLabel: toss.lineLabel,
      kind: toss.kind,
      movement: toss.movement,
    };
  });

  return {
    method: METHOD,
    convention: CONVENTION,
    tosses,
    originalBits,
    changedBits,
    changingPositions,
    changingLines,
    hasChangedHexagram: changedBits !== null,
  };
}

/**
 * 以文本绘制卦象（上爻在上、初爻在下）。
 * @param {string} bits 自下而上的六位阴阳字符串。
 * @param {number[]} [movingPositions] 需要标注动爻的爻位索引。
 */
export function formatHexagramDiagram(bits, movingPositions = []) {
  if (typeof bits !== 'string' || !/^[01]{6}$/.test(bits)) throw new TypeError('bits 必须是六位 0/1 字符串');
  const lines = [];
  for (let index = 5; index >= 0; index -= 1) {
    const yang = bits[index] === '1';
    const bar = yang ? '━━━━━━━━' : '━━━　━━━';
    const marker = movingPositions.includes(index) ? '  ● 动' : '';
    lines.push(`${bar}${marker}`);
  }
  return lines.join('\n');
}
