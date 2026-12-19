import { randomUUID } from 'node:crypto';
import { castHexagram } from './lib/casting.js';
import { loadLibrary, resolveReading } from './lib/library.js';
import { buildInterpretationPrompt, buildReceipt, normalizeQuestion, QUESTION_MAX_LENGTH } from './lib/prompt.js';
import { createVersionService, registerVersionRoute } from './lib/version.js';

export const name = 'zhouyi';
export const inject = ['commands', 'tools'];

const USAGE = '用法：/zhouyi 你想问的问题。例如：/zhouyi 我该如何推进眼前的工作？';
const TOOL_NAME = 'zhouyi_divination';

function errorText(error) {
  return error instanceof Error && error.message ? error.message : String(error);
}

/**
 * 注册 `/zhouyi` 人类命令与 `zhouyi_divination` 模型工具。
 * 两条路径共用同一次摇卦、同一份静态经文与同一份解读提示。
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx) {
  const library = loadLibrary();
  const versions = createVersionService();
  registerVersionRoute(ctx, versions);

  const prepare = (rawQuestion) => {
    const question = normalizeQuestion(rawQuestion);
    const cast = castHexagram();
    const reading = resolveReading(cast, library);
    const briefing = buildInterpretationPrompt({ question, cast, reading });
    return { question, cast, reading, briefing };
  };

  ctx.commands.register({
    name: 'zhouyi',
    description: '周易铜钱解卦：三枚铜钱摇卦，仅依白话卦辞、爻辞解读',
    input: { hint: '<你想问的问题>' },
    handler(invocation) {
      const rawQuestion = invocation.rawInput.trim();
      if (rawQuestion.length === 0) return { kind: 'error', text: `请写下你想问的问题。${USAGE}` };
      try {
        const prepared = prepare(rawQuestion);
        const wasRunning = invocation.agent.status === 'running';
        const message = {
          id: randomUUID(),
          role: 'user',
          source: { kind: 'zhouyi' },
          content: [{ type: 'text', text: prepared.briefing }],
        };
        invocation.agent.followup(message);
        return {
          kind: 'success',
          text: buildReceipt({ question: prepared.question, cast: prepared.cast, reading: prepared.reading, wasRunning }),
        };
      } catch (error) {
        return { kind: 'error', text: `解卦未能开始：${errorText(error)}` };
      }
    },
  });

  ctx.tools.register({
    name: TOOL_NAME,
    description: '用三枚铜钱为用户所问之事摇卦，返回本卦、变卦（若有）、动爻及对应的白话卦辞和六条爻辞。当用户想占问、起卦、摇卦、解卦，或询问某事的周易启示时调用。调用后必须只依据返回的白话卦辞、爻辞直接解读，不要自行另起卦，不要使用天干地支、五行、六亲、纳甲、神煞等术数，也不要编造未返回的经文。每次调用都是一次新的独立摇卦；不要为了解读已有结果而再次调用，不要因一般知识问答、问候或需要专业确定结论的问题调用。',
    parameters: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description: `用户想占问的具体问题，尽量保留用户原意与关键背景，整理为一句完整问句（1–${QUESTION_MAX_LENGTH} 个字符）。`,
        },
      },
      required: ['question'],
      additionalProperties: false,
    },
    host: 'independent',
    output: {
      schema: {
        type: 'object',
        properties: {
          briefing: { type: 'string', description: '包含摇卦记录、白话卦爻辞与解读要求的完整文本。' },
        },
        required: ['briefing'],
        additionalProperties: false,
      },
      render: (_args, value) => [{ type: 'text', text: value.briefing }],
    },
    async execute(args) {
      const prepared = prepare(args.question);
      return { briefing: prepared.briefing };
    },
    isConcurrencySafe() {
      return true;
    },
  });
}
