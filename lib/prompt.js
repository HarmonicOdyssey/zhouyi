/** 用户问题长度上限，避免把异常大的输入直接注入解读上下文。 */
export const QUESTION_MAX_LENGTH = 2000;

/**
 * 清理并校验用户所问的问题。
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeQuestion(value) {
  if (typeof value !== 'string') throw new TypeError('问题必须是文本。');
  const question = value.trim();
  if (question.length === 0) throw new Error('请先写下你想问的问题，问题不能为空。');
  if (question.length > QUESTION_MAX_LENGTH) {
    throw new Error(`问题过长，请缩短到 ${QUESTION_MAX_LENGTH} 个字符以内（当前 ${question.length} 个字符）。`);
  }
  return question;
}

function pad2(number) {
  return String(number).padStart(2, '0');
}

function describeToss(toss) {
  const connector = toss.index === 0 ? '（下）' : toss.index === 5 ? '（上）' : '';
  const arithmetic = `${toss.values.join('+')}=${toss.sum}`;
  const alias = `（${toss.alias}）`;
  const change = toss.changing ? '【动爻】' : '';
  return `${toss.positionLabel}${connector}：${toss.coins.join('、')} → ${arithmetic}，${toss.kind}${alias}，${toss.movement}${change}`;
}

function heading(hexagram) {
  return `第${pad2(hexagram.number)}卦 ${hexagram.fullName}`;
}

function movementRemark(cast, index) {
  const toss = cast.tosses[index];
  return toss.changing ? `　【动爻：${toss.kind}，${toss.movement}】` : '';
}

/**
 * 构造交给当前模型的白话经义解读提示。提示只包含问题、摇卦记录和白话卦爻辞，
 * 不包含任何干支、五行、六亲等术数资料。
 * @param {{ question: string, cast: ReturnType<import('./casting.js').castHexagram>, reading: ReturnType<import('./library.js').resolveReading> }} input
 */
export function buildInterpretationPrompt({ question, cast, reading }) {
  const cleanQuestion = normalizeQuestion(question);
  const { original, changed, changingPositions } = reading;
  const moving = cast.changingLines.map((line) => line.originalLabel);
  const tossLines = cast.tosses.map(describeToss).join('\n');
  const originalLines = original.lines.map((line, index) => {
    return `${line.label}：${line.text}${movementRemark(cast, index)}`;
  }).join('\n');
  const allMoving = changingPositions.length === 6;

  const sections = [
    '请你担任《周易》经文的解卦助手。请依据下面这次“三枚铜钱摇卦”的结果，紧扣用户的问题，仅从所附白话卦辞、爻辞出发进行解读。',
    `【用户的问题】\n${cleanQuestion}`,
    `【摇卦记录】\n方法：三枚铜钱合摇六次，从下往上依次记为初爻至上爻。\n约定：铜钱“背”为阳面，记3；“字”为阴面，记2；三枚相加得6、7、8、9。\n6＝老阴（交，阴爻动而变阳）；7＝少阳（单，阳爻不变）；8＝少阴（拆，阴爻不变）；9＝老阳（重，阳爻动而变阴）。\n${tossLines}\n摇卦结果：本卦为「${original.fullName}」（${heading(original)}）；${changed === null ? '六爻皆不变，没有变卦。' : `变卦为「${changed.fullName}」（${heading(changed)}）；动爻为${moving.join('、')}。`}`,
    `【本卦】${heading(original)}\n卦辞（白话）：\n${original.judgment}\n\n爻辞（白话，自初爻至上爻）：\n${originalLines}`,
  ];

  if (changed === null) {
    sections.push('【变卦】无。六爻都不动，本次只依据本卦的卦辞和爻辞解读。');
  } else {
    const changedRows = changed.lines.map((line, index) => {
      const suffix = changingPositions.includes(index) ? '　【由本卦动爻变来】' : '';
      return `${line.label}：${line.text}${suffix}`;
    }).join('\n');
    sections.push(`【变卦】${heading(changed)}（由本卦动爻变化而来）\n变卦的爻位与本卦一一对应；本卦的${moving.join('、')}为动爻，变化后成为变卦对应爻位的爻。\n卦辞（白话）：\n${changed.judgment}\n\n爻辞（白话，自初爻至上爻）：\n${changedRows}`);
  }

  if (allMoving && original.yong !== undefined) {
    sections.push(`【${original.yong.label}（白话）】\n${original.yong.text}\n本次六爻全动，按传统用例同时参考${original.yong.label}。`);
  }

  sections.push([
    '【解读要求】',
    '1. 上面的摇卦结果已经确定；不要再次调用 zhouyi_divination，不要重新摇卦，也不要改换卦象。',
    '2. 只使用上文提供的白话卦辞、爻辞来阐释，不补写未提供的古文、其他卦、彖传、象传、文言或后世注疏。某条文本与问题关联不大时可以略过，但不要曲解或编造。',
    '3. 有动爻时，以本卦卦辞和动爻爻辞为重点，结合变卦的卦辞及对应爻辞观察事情的后续趋向；无动爻时，以本卦卦辞统摄全卦，并综合六爻所示的阶段与处境来理解。六爻全动且提供用九或用六时，也要参考该条。',
    '4. 严禁引入天干地支、五行生克、六亲、纳甲、世应、六神、神煞、卦身、互卦、错卦、综卦、梅花易数、八字、星座等任何其他术数体系。这里只做白话经文的义理解读。',
    '5. 先简要说明卦象（本卦、动爻、有无变卦），再结合用户的具体处境分析。清楚区分“经文明示”与“据此作出的推断”；经文是象征与人生智慧，不要把它说成确定事实或必然结果。',
    '6. 语气平和、审慎、有同理心，不制造恐惧，不替代医疗、法律、投资等专业意见；涉及重大决定时，提醒用户结合实际信息和专业建议。',
    '7. 最后给出 2–4 条贴合经文、可以落地行动的建议。请用简体中文和清晰的 Markdown 回答，篇幅约 600–1000 字。开头用一小段列出本卦、变卦与动爻；逐爻分析时优先用纵向小节或短段落，每个动爻把“经文明示”与“据此推断”分开写。如果使用表格，第二列必须明确标为“解读（推断，非经文）”，不要把大段文字并排塞进宽表格。',
    '8. 回答末尾必须另起一段，完整写出下面这句话，不要省略或改写：“本次为随机摇卦，解读仅供反思参考，不预示结果，也不替代医疗、法律、投资等专业意见。”',
  ].join('\n'));

  return sections.join('\n\n');
}

/**
 * 斜杠命令回执：简短说明本次卦象已交给当前会话模型。
 * @param {{ question: string, cast: ReturnType<import('./casting.js').castHexagram>, reading: ReturnType<import('./library.js').resolveReading>, wasRunning: boolean }} input
 */
export function buildReceipt({ question, cast, reading, wasRunning }) {
  const { original, changed } = reading;
  const moving = cast.changingLines.map((line) => line.originalLabel);
  const compactQuestion = question.replace(/\s+/g, ' ').trim();
  const shownQuestion = compactQuestion.length > 18 ? `${compactQuestion.slice(0, 18)}…` : compactQuestion;
  const status = wasRunning ? '已排队，待当前回答结束后解读' : '已交给当前模型解读';
  const shortChange = changed === null ? '（无变卦）' : ` → ${changed.fullName}`;
  const firstLine = `${status}｜${original.fullName}${shortChange}｜问：${shownQuestion}`;
  const changedDetail = changed === null ? '无（六爻皆静）' : `${changed.fullName}（第${changed.number}卦）`;
  const movingDetail = moving.length === 0 ? '无' : moving.join('、');
  const secondLine = `本卦：${original.fullName}（第${original.number}卦）｜变卦：${changedDetail}｜动爻：${movingDetail}｜完整问题：${compactQuestion}`;
  return `${firstLine}\n${secondLine}`;
}
