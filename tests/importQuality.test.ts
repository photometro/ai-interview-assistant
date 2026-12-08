import assert from 'node:assert/strict';
import test from 'node:test';
import { AI_SUGGESTED_ANSWER_REVIEW_TAG, applyAISuggestedAnswer, filterAiImportEvidence, filterImportBatchScopeWarnings, filterImportReviewFindings, filterImportedQuestions, inferImportCategoryFromSource, isQuestionCoveredByContext, matchExistingImportQuestion } from '../src/lib/importQuality.ts';

const question = (input: Partial<Parameters<typeof filterImportedQuestions>[0][number]> & { question: string }) => ({
  question: input.question,
  answer: input.answer ?? '',
  category: input.category ?? '基础知识',
  type: input.type ?? 'knowledge' as const,
  sourceExcerpt: input.sourceExcerpt ?? input.question,
  tags: input.tags ?? [],
});

test('统一筛选会过滤说明行和空题干，但保留不同题型的有效问法', () => {
  const result = filterImportedQuestions([
    question({ question: '参考答案：A' }),
    question({ question: '请描述一次线上服务发生故障时，你如何定位并恢复？', type: 'experience' }),
    question({ question: '用户连续反馈页面无法打开，你会如何分层排查？', type: 'scenario' }),
    question({ question: '说明 TCP 三次握手的目的。' }),
  ]);

  assert.equal(result.questions.length, 3);
  assert.equal(result.report.dropped, 1);
});

test('同分类重复题目合并，补齐缺失答案并保留来源标签', () => {
  const result = filterImportedQuestions([
    question({ question: 'HTTP 缓存如何进行协商？', tags: ['浏览器'] }),
    question({ question: 'HTTP 缓存如何进行协商？', answer: '通过 ETag 或 Last-Modified 与服务端协商。', tags: ['性能'] }),
  ]);

  assert.equal(result.questions.length, 1);
  assert.match(result.questions[0].answer, /ETag/u);
  assert.deepEqual(result.questions[0].tags, ['浏览器', '性能']);
  assert.equal(result.report.duplicates, 1);
});

test('AI 分类与本机分类不同但题干相同，应匹配本机题目而不重复新增', () => {
  const local = question({ question: 'React 列表重排时，key 为什么应保持稳定？', category: '前端框架', answer: '本机答案' });
  const ai = question({ question: local.question, category: 'knowledge', answer: 'AI 重复答案' });

  const result = matchExistingImportQuestion(ai, [local]);
  assert.equal(result.match, local);
  assert.equal(result.ambiguous, false);
  assert.equal(result.categoryMismatch, true);
});

test('相同题干在多个分类中且 AI 分类无法消歧时应跳过新增', () => {
  const local = [
    question({ question: '如何处理系统中的异常情况？', category: '前端' }),
    question({ question: '如何处理系统中的异常情况？', category: '后端' }),
  ];

  const result = matchExistingImportQuestion(question({ question: local[0].question, category: 'knowledge' }), local);
  assert.equal(result.match, null);
  assert.equal(result.ambiguous, true);
});

test('重复题答案相互冲突时不猜测，留空并标记核对', () => {
  const result = filterImportedQuestions([
    question({ question: '数据库事务的默认隔离级别是什么？', answer: 'READ COMMITTED' }),
    question({ question: '数据库事务的默认隔离级别是什么？', answer: 'REPEATABLE READ' }),
  ]);

  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].answer, '');
  assert.equal(result.report.answerConflicts, 1);
  assert.match(result.report.warnings.join(' '), /相互冲突/u);
});

test('相同题干在不同分类中保留，避免跨学科误删', () => {
  const result = filterImportedQuestions([
    question({ question: '如何理解系统中的风险？', category: '财务管理' }),
    question({ question: '如何理解系统中的风险？', category: '医疗安全' }),
  ]);

  assert.equal(result.questions.length, 2);
});

test('AI 单独提取的阅读小题能匹配包含整段阅读材料的本机题卡', () => {
  const existing = question({
    category: '英语',
    question: '阅读材料：短文内容。\n26. What may be more effective?\n\nA. A short routine.\nB. A long session.',
    sourceExcerpt: '阅读材料：短文内容。 26. What may be more effective? A. A short routine. B. A long session.',
  });
  assert.equal(isQuestionCoveredByContext({ question: 'What may be more effective?' }, existing), true);
  assert.equal(isQuestionCoveredByContext({ question: 'What is DNS?' }, existing), false);
  assert.equal(isQuestionCoveredByContext({ question: 'What?' }, existing), false);
});

test('AI 导入只接受可在原文找到的题干，并清除无来源答案', () => {
  const candidates = [
    { ...question({ question: 'React 中 key 有什么作用？', sourceExcerpt: '1. React 中 key 有什么作用？' }), answer: '用于标识列表项。', answerEvidence: '' },
    { ...question({ question: 'React Fiber 如何调度任务？', sourceExcerpt: 'React Fiber 如何调度任务？' }), answer: '', answerEvidence: '' },
  ];
  const source = '第一章 React\n1. React 中 key 有什么作用？\n答案：列表渲染中用于标识节点。';
  const evidence = filterAiImportEvidence(candidates, source);
  const result = filterImportedQuestions(evidence.questions);

  assert.equal(evidence.rejected, 1);
  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].answer, '');
  assert.equal(evidence.answersCleared, 1);
});

test('过长答案不会拖垮整份资料导入', () => {
  const result = filterImportedQuestions([question({ question: '怎样设计可靠的分页查询？', answer: '答'.repeat(12001) })]);
  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].answer, '');
  assert.equal(result.report.answersCleared, 1);
});

test('AI 补题使用原文邻近章节分类，不把题型标签当成学科分类', () => {
  const source = '客户服务岗位情景题\n投诉处理\n材料说明\n题目 | 参考答案 | 分类\n客户反馈的问题？ | 先核对 | 投诉处理\n新问题如何升级？';
  assert.equal(inferImportCategoryFromSource({ category: 'scenario', question: '新问题如何升级？', sourceExcerpt: '新问题如何升级？' }, source), '投诉处理');
  assert.equal(inferImportCategoryFromSource({ category: '业务面试', question: '新问题如何升级？', sourceExcerpt: '新问题如何升级？' }, source), '业务面试');
});

test('AI 把选择项误填成分类时，按题目原文恢复学科章节', () => {
  const source = '## 第二部分 英语（16—30 题）\n26. What may be more effective?\n\nA. A short routine.\nB. A long session.';
  assert.equal(inferImportCategoryFromSource({ category: 'A. A short routine. B. A long session.', question: 'What may be more effective?', sourceExcerpt: '26. What may be more effective?\n\nA. A short routine.\nB. A long session.' }, source), '英语');
  const markdownSource = '## 第二部分 英语（16—30 题）\n**26.** What may be more effective?\n\nA. A short routine.\nB. A long session.';
  assert.equal(inferImportCategoryFromSource({ category: 'B. A short routine.', question: 'What may be more effective?', sourceExcerpt: 'What may be more effective? A. A short routine. B. A long session.' }, markdownSource), '英语');
  const sameSubject = '## 第一部分 政治理论（1—15题）\n**1.** 马克思主义哲学认为，世界的本原是\n\nA. 意识　B. 物质　C. 绝对精神　D. 经验\n\n**2.** 检验认识真理性的唯一标准是\n\nA. 逻辑证明　B. 多数人的意见　C. 社会实践　D. 个人体验';
  assert.equal(inferImportCategoryFromSource({ category: 'A. 逻辑证明　B. 多数人的意见　C. 社会实践　D. 个人体验', question: '检验认识真理性的唯一标准是', sourceExcerpt: '检验认识真理性的唯一标准是' }, sameSubject), '政治理论');
  const programming = '## 第四部分 计算机基础与程序设计（46—60题）\n54. 执行下列程序片段后输出的是\n```c\nint i = 1;\n```\n**59.** 栈（Stack）的基本特点是\n\nA. 先进先出\nB. 后进先出';
  assert.equal(inferImportCategoryFromSource({ category: 'c', question: '栈（Stack）的基本特点是', sourceExcerpt: '栈（Stack）的基本特点是 A. 先进先出 B. 后进先出' }, programming), '计算机基础与程序设计');
});

test('AI 来源摘录带入上一个章节时，分类锚点仍跟随题干位置', () => {
  const source = [
    '## 面试表达 · 真实经历',
    '6. 请讲一次你处理线上故障的经历。',
    '## 题目体检样例',
    '7. 如何优化系统？',
    '8. 怎样提升系统稳定性？',
  ].join('\n');
  const candidate = {
    category: 'experience',
    question: '如何优化系统？',
    sourceExcerpt: '## 面试表达 · 真实经历\n6. 请讲一次你处理线上故障的经历。\n## 题目体检样例\n7. 如何优化系统？',
  };

  assert.equal(inferImportCategoryFromSource(candidate, source), '题目体检样例');
});

test('批次中的 AI 不会把“其余题目未输入”误报给用户', () => {
  const warnings = filterImportBatchScopeWarnings([
    '本次仅处理前 20 题（questionIndex 0—19），其余题目未在本次输入范围内。',
    '第 13 题选项标号重复，建议核对原卷。',
    '本卷没有附官方答案，请将 AI 内容作为学习草稿。',
  ]);
  assert.deepEqual(warnings, ['第 13 题选项标号重复，建议核对原卷。', '本卷没有附官方答案，请将 AI 内容作为学习草稿。']);
});

test('采用 AI 建议答案不会覆盖原答案、伪造原文摘录，并持久标记待核验', () => {
  const local = question({ question: '什么是数据库事务？', sourceExcerpt: '数据库基础\n1. 什么是数据库事务？', answer: '' });
  const accepted = applyAISuggestedAnswer(local, '事务是一组满足 ACID 特性的数据库操作。');

  assert.equal(accepted.answer, '事务是一组满足 ACID 特性的数据库操作。');
  assert.equal(accepted.sourceExcerpt, local.sourceExcerpt);
  assert.ok(accepted.tags.includes(AI_SUGGESTED_ANSWER_REVIEW_TAG));
  assert.equal(applyAISuggestedAnswer({ ...local, answer: '原参考答案' }, '新答案').answer, '原参考答案');
  assert.equal(applyAISuggestedAnswer(local, '   '), local);
});

test('AI 体检不会仅因答案相同就把不同提问焦点判为重复题', () => {
  const titles = new Map([
    [9, '10. 中国特色社会主义最本质的特征是\nA. 人民当家作主\nB. 中国共产党领导'],
    [10, '11. 中国特色社会主义制度的最大优势是\nA. 市场经济体制\nB. 中国共产党领导'],
  ]);
  const findings = [{
    questionIndex: 9,
    relatedQuestionIndices: [10],
    issue: 'possible-duplicate' as const,
    summary: '两题答案相同，考查对象和预期回答高度重合。',
    suggestion: '请核对是否为重复题。',
    evidenceExcerpt: '',
  }];

  const result = filterImportReviewFindings(findings, titles);
  assert.equal(result.findings.length, 0);
  assert.equal(result.omitted, 1);
});

test('AI 体检过滤自我撤回及没有可执行结论的发现', () => {
  const titles = new Map([[57, '58. 哪一项能正确表示范围判断？']]);
  const findings = [{
    questionIndex: 57,
    relatedQuestionIndices: [],
    issue: 'ambiguous' as const,
    summary: '题意可能有歧义。',
    suggestion: '经复核，本题无实质问题，无需修订。',
    evidenceExcerpt: '',
  }];

  const result = filterImportReviewFindings(findings, titles);
  assert.equal(result.findings.length, 0);
  assert.equal(result.omitted, 1);
});

test('AI 体检保留提问焦点相同且提供关联题号的重复题建议', () => {
  const titles = new Map([
    [0, 'HTTP 缓存协商使用什么请求头？'],
    [2, 'HTTP 协商缓存需要使用什么请求头？'],
  ]);
  const findings = [{
    questionIndex: 0,
    relatedQuestionIndices: [2],
    issue: 'possible-duplicate' as const,
    summary: '两题询问的知识点与预期答案相同。',
    suggestion: '请确认是否保留其中一题。',
    evidenceExcerpt: '',
  }];

  const result = filterImportReviewFindings(findings, titles);
  assert.equal(result.findings.length, 1);
  assert.equal(result.omitted, 0);
});
