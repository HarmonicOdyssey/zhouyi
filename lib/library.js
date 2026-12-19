import { readFileSync } from 'node:fs';

const DATA_URL = new URL('../data/hexagrams.json', import.meta.url);
const EXPECTED_COUNT = 64;
const EXPECTED_LINES = 6;

function assertNonEmptyString(value, path) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`周易静态文本数据错误：${path} 必须是非空字符串`);
  }
}

/**
 * 校验并索引静态白话卦爻辞数据。加载时一次性失败，避免运行时才暴露残损数据。
 * @param {unknown} raw 解析后的数据对象。
 */
export function createLibrary(raw) {
  if (raw === null || typeof raw !== 'object' || !Array.isArray(raw.hexagrams)) {
    throw new TypeError('周易静态文本数据错误：缺少 hexagrams 数组');
  }
  if (raw.hexagrams.length !== EXPECTED_COUNT) {
    throw new TypeError(`周易静态文本数据错误：应有 ${EXPECTED_COUNT} 卦，实际 ${raw.hexagrams.length} 卦`);
  }

  const byNumber = new Map();
  const byBinary = new Map();
  for (const [position, hexagram] of raw.hexagrams.entries()) {
    if (hexagram === null || typeof hexagram !== 'object') {
      throw new TypeError(`周易静态文本数据错误：hexagrams[${position}] 不是对象`);
    }
    const { number, name, fullName, binary, judgment, lines, yong } = hexagram;
    const where = `hexagrams[${position}]`;
    if (!Number.isInteger(number) || number < 1 || number > EXPECTED_COUNT) {
      throw new TypeError(`周易静态文本数据错误：${where}.number 无效`);
    }
    if (number !== position + 1) {
      throw new TypeError(`周易静态文本数据错误：第 ${number} 卦位置不正确`);
    }
    if (byNumber.has(number)) throw new TypeError(`周易静态文本数据错误：第 ${number} 卦重复`);
    assertNonEmptyString(name, `${where}.name`);
    assertNonEmptyString(fullName, `${where}.fullName`);
    if (typeof binary !== 'string' || !/^[01]{6}$/.test(binary)) {
      throw new TypeError(`周易静态文本数据错误：第 ${number} 卦 binary 必须是六位 0/1 字符串`);
    }
    if (byBinary.has(binary)) throw new TypeError(`周易静态文本数据错误：binary ${binary} 重复`);
    assertNonEmptyString(judgment, `${where}.judgment`);
    if (!Array.isArray(lines) || lines.length !== EXPECTED_LINES) {
      throw new TypeError(`周易静态文本数据错误：第 ${number} 卦应恰有 ${EXPECTED_LINES} 条爻辞`);
    }
    for (const [lineIndex, line] of lines.entries()) {
      if (line === null || typeof line !== 'object') {
        throw new TypeError(`周易静态文本数据错误：第 ${number} 卦第 ${lineIndex + 1} 爻不是对象`);
      }
      assertNonEmptyString(line.label, `${where}.lines[${lineIndex}].label`);
      assertNonEmptyString(line.text, `${where}.lines[${lineIndex}].text`);
    }
    if (yong !== undefined) {
      if (number !== 1 && number !== 2) throw new TypeError(`周易静态文本数据错误：仅乾、坤可有 yong`);
      if (yong === null || typeof yong !== 'object') throw new TypeError(`周易静态文本数据错误：${where}.yong 无效`);
      assertNonEmptyString(yong.label, `${where}.yong.label`);
      assertNonEmptyString(yong.text, `${where}.yong.text`);
    }
    if ((number === 1 || number === 2) && yong === undefined) {
      throw new TypeError(`周易静态文本数据错误：第 ${number} 卦缺少用九/用六`);
    }
    byNumber.set(number, hexagram);
    byBinary.set(binary, hexagram);
  }

  return {
    hexagrams: raw.hexagrams,
    get(number) {
      return byNumber.get(number);
    },
    findByBinary(binary) {
      return byBinary.get(binary);
    },
  };
}

/** 从插件包内的 data/hexagrams.json 读取并校验静态文本。 */
export function loadLibrary() {
  const raw = JSON.parse(readFileSync(DATA_URL, 'utf8'));
  return createLibrary(raw);
}

/**
 * 将摇卦结果映射为可发送给模型的经文集合。
 * @param {ReturnType<import('./casting.js').castHexagram>} cast
 * @param {ReturnType<typeof createLibrary>} library
 */
export function resolveReading(cast, library) {
  const original = library.findByBinary(cast.originalBits);
  if (original === undefined) throw new Error(`找不到二进制为 ${cast.originalBits} 的卦`);
  if (cast.changedBits === null) {
    return { original, changed: null, changingPositions: cast.changingPositions };
  }
  const changed = library.findByBinary(cast.changedBits);
  if (changed === undefined) throw new Error(`找不到二进制为 ${cast.changedBits} 的变卦`);
  return { original, changed, changingPositions: cast.changingPositions };
}
