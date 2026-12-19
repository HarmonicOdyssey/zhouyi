import test from 'node:test';
import assert from 'node:assert/strict';
import { castHexagram } from '../lib/casting.js';
import { loadLibrary, resolveReading } from '../lib/library.js';
import { buildInterpretationPrompt, buildReceipt, normalizeQuestion, QUESTION_MAX_LENGTH } from '../lib/prompt.js';

const library = loadLibrary();

function prepare(cast, question = '我应该如何安排本周的学习？') {
  return { question, cast, reading: resolveReading(cast, library) };
}

function allYangStatic() {
  let cursor = 0;
  return castHexagram({ randomInt: () => [0, 1, 1][cursor++ % 3] });
}

test('无变卦提示包含问题、本卦全部白话卦爻辞，并明确只读本卦', () => {
  const cast = allYangStatic();
  const reading = resolveReading(cast, library);
  assert.equal(reading.original.number, 1);
  assert.equal(reading.changed, null);
  const question = '  我该如何安排本周的学习？  ';
  const prompt = buildInterpretationPrompt(prepare(cast, question));
  assert.match(prompt, /【用户的问题】\n我该如何安排本周的学习？/);
  assert.match(prompt, /本卦为「乾为天」（第01卦 乾为天）；六爻皆不变，没有变卦。/);
  assert.match(prompt, /【本卦】第01卦 乾为天/);
  assert.ok(prompt.includes(reading.original.judgment));
  for (const line of reading.original.lines) assert.ok(prompt.includes(`${line.label}：${line.text}`));
  assert.match(prompt, /【变卦】无。六爻都不动/);
  assert.doesNotMatch(prompt, /【用九（白话）】/);
  assert.doesNotMatch(prompt, /【用六（白话）】/);
  assert.doesNotMatch(prompt, /由本卦动爻变化而来/);
  assert.match(prompt, /严禁引入天干地支、五行生克、六亲/);
  assert.match(prompt, /不要再次调用 zhouyi_divination/);
  assert.match(prompt, /篇幅约 600–1000 字/);
  assert.ok(prompt.includes('第二列必须明确标为“解读（推断，非经文）”'));
  assert.ok(prompt.includes('本次为随机摇卦，解读仅供反思参考，不预示结果，也不替代医疗、法律、投资等专业意见。'));
  assert.equal((prompt.match(/【解读要求】/g) ?? []).length, 1);
});

test('乾卦六爻全动：显示坤为变卦、六条动爻和白话用九', () => {
  const cast = castHexagram({ randomInt: () => 0 });
  const reading = resolveReading(cast, library);
  assert.equal(reading.original.number, 1);
  assert.equal(reading.changed.number, 2);
  const prompt = buildInterpretationPrompt(prepare(cast, '面对新的机会，我该注意什么？'));
  assert.match(prompt, /变卦为「坤为地」（第02卦 坤为地）；动爻为初九、九二、九三、九四、九五、上九。/);
  assert.match(prompt, /【变卦】第02卦 坤为地（由本卦动爻变化而来）/);
  assert.ok(prompt.includes(reading.changed.judgment));
  for (const line of reading.changed.lines) assert.ok(prompt.includes(`${line.label}：${line.text}　【由本卦动爻变来】`));
  assert.ok(prompt.includes(`【用九（白话）】\n${reading.original.yong.text}`));
  assert.doesNotMatch(prompt, /【用六（白话）】/);
  assert.equal((prompt.match(/【动爻：老阳，阳爻动而变阴】/g) ?? []).length, 6);
  assert.equal((prompt.match(/【由本卦动爻变来】/g) ?? []).length, 6);
  assert.equal((prompt.match(/【动爻】/g) ?? []).length, 6);
});

test('坤卦六爻全动：显示乾为变卦并参考白话用六', () => {
  const cast = castHexagram({ randomInt: () => 1 });
  const reading = resolveReading(cast, library);
  assert.equal(reading.original.number, 2);
  assert.equal(reading.changed.number, 1);
  const prompt = buildInterpretationPrompt(prepare(cast, '团队合作中我该守住什么？'));
  assert.match(prompt, /本卦为「坤为地」（第02卦 坤为地）；变卦为「乾为天」（第01卦 乾为天）/);
  assert.ok(prompt.includes(`【用六（白话）】\n${reading.original.yong.text}`));
  assert.doesNotMatch(prompt, /【用九（白话）】/);
  assert.equal((prompt.match(/【动爻：老阴，阴爻动而变阳】/g) ?? []).length, 6);
});

test('部分动爻：只标注本卦动爻并在变卦标出对应爻位，不附用九用六', () => {
  const draws = [0, 0, 1, 0, 0, 0, 1, 1, 1, 0, 1, 1, 0, 0, 0, 0, 1, 1];
  let cursor = 0;
  const cast = castHexagram({ randomInt: () => draws[cursor++] });
  const reading = resolveReading(cast, library);
  assert.equal(cast.originalBits, '010111');
  assert.equal(cast.changedBits, '001101');
  const prompt = buildInterpretationPrompt(prepare(cast, '这次合作能否顺利推进？'));
  assert.match(prompt, /动爻为九二、六三、九五。/);
  assert.ok(prompt.includes(`【本卦】第${String(reading.original.number).padStart(2, '0')}卦 ${reading.original.fullName}`));
  assert.ok(prompt.includes(`【变卦】第${String(reading.changed.number).padStart(2, '0')}卦 ${reading.changed.fullName}（由本卦动爻变化而来）`));
  assert.equal((prompt.match(/【动爻：/g) ?? []).length, 3);
  assert.equal((prompt.match(/【由本卦动爻变来】/g) ?? []).length, 3);
  assert.match(prompt, /九二：.*【动爻：老阳，阳爻动而变阴】/);
  assert.match(prompt, /六三：.*【动爻：老阴，阴爻动而变阳】/);
  assert.match(prompt, /九五：.*【动爻：老阳，阳爻动而变阴】/);
  assert.doesNotMatch(prompt, /（白话）】/);
  assert.match(prompt, /摇卦记录/);
  assert.match(prompt, /初爻（下）：背、背、字 → 3\+3\+2=8，少阴（拆），阴爻不变/);
  assert.match(prompt, /上爻（上）：背、字、字 → 3\+2\+2=7，少阳（单），阳爻不变/);
});

test('问题校验：去首尾空白并拒绝空问题、超长问题和非文本', () => {
  assert.equal(normalizeQuestion('  问一件事\n'), '问一件事');
  assert.throws(() => normalizeQuestion(''), /问题不能为空/);
  assert.throws(() => normalizeQuestion(' \n\t '), /问题不能为空/);
  assert.throws(() => normalizeQuestion(42), /必须是文本/);
  assert.equal(normalizeQuestion('好'.repeat(QUESTION_MAX_LENGTH)).length, QUESTION_MAX_LENGTH);
  assert.throws(() => normalizeQuestion('好'.repeat(QUESTION_MAX_LENGTH + 1)), /问题过长/);
});

test('命令回执区分静卦、变卦与忙碌会话', () => {
  const staticCast = allYangStatic();
  const staticReading = resolveReading(staticCast, library);
  const idle = buildReceipt({ question: '  我该如何安排本周的学习？ ', cast: staticCast, reading: staticReading, wasRunning: false });
  const idleLines = idle.split('\n');
  assert.equal(idleLines.length, 2);
  assert.equal(idleLines[0], '已交给当前模型解读｜乾为天（无变卦）｜问：我该如何安排本周的学习？');
  assert.equal(idleLines[1], '本卦：乾为天（第1卦）｜变卦：无（六爻皆静）｜动爻：无｜完整问题：我该如何安排本周的学习？');

  const movingCast = castHexagram({ randomInt: () => 0 });
  const movingReading = resolveReading(movingCast, library);
  const longQuestion = '这是一个用于检查长问题在回执首行中被安全截断、而在第二行仍完整保留的测试问题，后面还有更多文字。';
  const busy = buildReceipt({ question: longQuestion, cast: movingCast, reading: movingReading, wasRunning: true });
  const busyLines = busy.split('\n');
  assert.equal(busyLines.length, 2);
  assert.match(busyLines[0], /^已排队，待当前回答结束后解读｜乾为天 → 坤为地｜问：这是一个用于检查长问题在回执首/);
  assert.ok(busyLines[0].endsWith('…'));
  assert.ok(!busyLines[0].includes(longQuestion));
  assert.equal(busyLines[1], `本卦：乾为天（第1卦）｜变卦：坤为地（第2卦）｜动爻：初九、九二、九三、九四、九五、上九｜完整问题：${longQuestion}`);
});
