import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, inject, name } from '../index.js';

function loadPlugin() {
  const commands = [];
  const tools = [];
  const ctx = {
    commands: { register(definition) { commands.push(definition); return () => {}; } },
    tools: { register(definition) { tools.push(definition); return () => {}; } },
  };
  apply(ctx);
  return { commands, tools, ctx };
}

test('插件导出、依赖声明和双入口注册', () => {
  assert.equal(name, 'zhouyi');
  assert.deepEqual(inject, ['commands', 'tools']);
  const { commands, tools } = loadPlugin();
  assert.equal(commands.length, 1);
  assert.equal(tools.length, 1);
  assert.equal(commands[0].name, 'zhouyi');
  assert.equal(commands[0].input.hint, '<你想问的问题>');
  assert.equal(commands[0].description, '周易铜钱解卦：三枚铜钱摇卦，仅依白话卦辞、爻辞解读');
  const tool = tools[0];
  assert.equal(tool.name, 'zhouyi_divination');
  assert.equal(tool.host, 'independent');
  assert.equal(tool.isConcurrencySafe(), true);
  assert.deepEqual(tool.parameters.required, ['question']);
  assert.equal(tool.parameters.additionalProperties, false);
  assert.equal(tool.output.schema.type, 'object');
  assert.equal(tool.output.schema.additionalProperties, false);
});

test('/zhouyi 将摇卦、经文和问题作为当前会话的模型输入并立即回执', () => {
  const { commands } = loadPlugin();
  const delivered = [];
  const agent = { status: 'idle', followup(message) { delivered.push(message); } };
  const result = commands[0].handler({
    agent, rawInput: '  我该如何推进这个项目？  ', signal: new AbortController().signal, attachments: [], commandId: 'cmd-test',
  });
  assert.equal(result.kind, 'success');
  assert.match(result.text, /^已交给当前模型解读｜/);
  assert.match(result.text, /｜问：我该如何推进这个项目？\n/);
  assert.match(result.text, /\n本卦：.+（第\d+卦）｜变卦：.+｜动爻：/);
  assert.match(result.text, /完整问题：我该如何推进这个项目？$/);
  assert.equal(delivered.length, 1);
  const message = delivered[0];
  assert.equal(message.role, 'user');
  assert.deepEqual(message.source, { kind: 'zhouyi' });
  assert.match(message.id, /^[0-9a-f-]{36}$/);
  assert.equal(message.content.length, 1);
  assert.equal(message.content[0].type, 'text');
  const text = message.content[0].text;
  assert.match(text, /【用户的问题】\n我该如何推进这个项目？/);
  assert.match(text, /【摇卦记录】/);
  assert.match(text, /【本卦】第\d{2}卦 /);
  assert.match(text, /卦辞（白话）：/);
  assert.match(text, /爻辞（白话，自初爻至上爻）：/);
  assert.match(text, /【解读要求】/);

  const second = commands[0].handler({ agent, rawInput: '第二个问题', signal: new AbortController().signal, attachments: [], commandId: 'cmd-test-2' });
  assert.equal(second.kind, 'success');
  assert.notEqual(delivered[1].id, message.id);
});

test('斜杠命令在运行时标记忙碌时说明将在当前回答后解读', () => {
  const { commands } = loadPlugin();
  const delivered = [];
  const result = commands[0].handler({
    agent: { status: 'running', followup(message) { delivered.push(message); } },
    rawInput: '这个问题稍后解读', signal: new AbortController().signal, attachments: [], commandId: 'cmd-test',
  });
  assert.equal(result.kind, 'success');
  assert.match(result.text, /^已排队，待当前回答结束后解读｜/);
  assert.equal(delivered.length, 1);
});

test('斜杠命令的空问题、超长问题和队列写入失败均返回明确错误', () => {
  const { commands } = loadPlugin();
  const agent = { status: 'idle', followup() {} };
  const invoke = (rawInput, target = agent) => commands[0].handler({
    agent: target, rawInput, signal: new AbortController().signal, attachments: [], commandId: 'cmd-test',
  });
  const empty = invoke('   ');
  assert.equal(empty.kind, 'error');
  assert.match(empty.text, /请写下你想问的问题/);
  assert.match(empty.text, /\/zhouyi/);
  const long = invoke('问'.repeat(2001));
  assert.equal(long.kind, 'error');
  assert.match(long.text, /问题过长/);
  const failed = invoke('正常问题', { status: 'idle', followup() { throw new Error('inbox rejected'); } });
  assert.equal(failed.kind, 'error');
  assert.match(failed.text, /解卦未能开始：inbox rejected/);
});

test('zhouyi_divination 工具返回完整白话提示并遵循参数校验', async () => {
  const { tools } = loadPlugin();
  const tool = tools[0];
  const value = await tool.execute({ question: '下个月换工作合适吗？' }, { signal: new AbortController().signal });
  assert.equal(typeof value.briefing, 'string');
  assert.match(value.briefing, /【用户的问题】\n下个月换工作合适吗？/);
  assert.match(value.briefing, /【本卦】第\d{2}卦 /);
  assert.match(value.briefing, /【解读要求】/);
  assert.match(value.briefing, /不要再次调用 zhouyi_divination/);
  const blocks = tool.output.render({ question: 'x' }, value);
  assert.equal(blocks.length, 1);
  assert.deepEqual(blocks[0], { type: 'text', text: value.briefing });
  await assert.rejects(() => tool.execute({ question: '  ' }, { signal: new AbortController().signal }), /问题不能为空/);
  await assert.rejects(() => tool.execute({ question: 3 }, { signal: new AbortController().signal }), /必须是文本/);
});

test('两次独立工具调用产生各自独立的摇卦结果与编号', async () => {
  const { tools } = loadPlugin();
  const tool = tools[0];
  const results = [];
  for (let i = 0; i < 4; i += 1) {
    const out = await tool.execute({ question: '测试随机性' }, { signal: new AbortController().signal });
    results.push(out.briefing);
  }
  // 4 次完全相同的概率约为 (1/4096)^3，实际可忽略；只要不是恒定实现就能看到差异。
  assert.ok(new Set(results).size > 1, '多次摇卦不应总是返回完全相同的文本');
});
