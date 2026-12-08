import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { File } from 'node:buffer';
import test from 'node:test';
import { inferImportQuestionType, parseDocument } from '../src/lib/importDocument.ts';

const fixture = (name: string) => new URL(`../examples/import-qa/${name}`, import.meta.url);

test('损坏末尾引号的 CSV 会逐行恢复，并合并重复题而不丢掉有效行', async () => {
  const text = await readFile(fixture('backend-database.csv'), 'utf8');
  const parsed = await parseDocument(new File([text], 'backend-database.csv', { type: 'text/csv' }));

  assert.equal(parsed.questions.length, 4);
  assert.equal(parsed.quality?.duplicates, 1);
  assert.ok(parsed.questions.some((question) => question.question.includes('同一笔支付请求')));
  assert.ok(parsed.warnings.some((warning) => warning.includes('未闭合的引号')));
});

test('格式正确的多行 CSV 单元格仍按一个记录解析', async () => {
  const text = '题目,参考答案\n"第一段问题，\n第二段补充条件？","第一段答案；\n第二段说明。"';
  const parsed = await parseDocument(new File([text], 'multiline.csv', { type: 'text/csv' }));

  assert.equal(parsed.questions.length, 1);
  assert.match(parsed.questions[0].question, /第二段补充条件/u);
  assert.match(parsed.questions[0].answer, /第二段说明/u);
  assert.equal(parsed.warnings.length, 0);
});

test('CSV 表头换序和跨行题干仍映射到正确列，选项按字母顺序输出', async () => {
  const text = await readFile(fixture('reordered-header-multiline.csv'), 'utf8');
  const parsed = await parseDocument(new File([text], 'reordered-header-multiline.csv', { type: 'text/csv' }));

  assert.equal(parsed.questions.length, 1);
  assert.equal(parsed.questions[0].category, '函数与极限');
  assert.equal(parsed.questions[0].answer, 'B');
  assert.match(parsed.questions[0].question, /请从选项中选择正确值/u);
  assert.match(parsed.questions[0].question, /A\. 0\nB\. 1\nC\. 不存在/u);
});

test('TSV 支持英文别名表头与带换行的题干、答案字段', async () => {
  const text = await readFile(fixture('english-header-multiline.tsv'), 'utf8');
  const parsed = await parseDocument(new File([text], 'english-header-multiline.tsv', { type: 'text/tab-separated-values' }));

  assert.equal(parsed.questions.length, 1);
  assert.equal(parsed.questions[0].category, '患者安全');
  assert.match(parsed.questions[0].question, /请说明核验和升级步骤/u);
  assert.match(parsed.questions[0].answer, /完整记录/u);
  assert.match(parsed.questions[0].sourceExcerpt, /核验和升级步骤/u);
});

test('混合 Markdown 题型保留章节、自由作答、答案区和选择题选项', async () => {
  const text = await readFile(fixture('mixed-question-layout.md'), 'utf8');
  const parsed = await parseDocument(new File([text], 'mixed-question-layout.md', { type: 'text/markdown' }));

  assert.equal(parsed.questions.length, 3);
  assert.deepEqual(parsed.questions.map((question) => question.category), ['数据库概念', '服务排查', '数学选择题']);
  assert.equal(parsed.questions[0].answer, '事务作为整体提交或回滚，不会只完成一部分。');
  assert.equal(parsed.questions[2].answer, '参考答案：B');
  assert.match(parsed.questions[2].question, /A\. x\+2\nB\. 2x\+2\nC\. 2x\nD\. x²\+2/u);
});

test('OCR 文本题号不误作分类，独立参考答案正文关联到上一题', { skip: typeof DOMParser === 'undefined' }, async () => {
  const text = await readFile(fixture('ocr-extracted-text.txt'), 'utf8');
  const parsed = await parseDocument(new File([text], 'ocr-extracted-text.txt', { type: 'text/plain' }));

  assert.equal(parsed.questions.length, 1);
  assert.equal(parsed.questions[0].category, '数据库并发控制');
  assert.equal(parsed.questions[0].question, '事务隔离级别主要解决什么问题？');
  assert.match(parsed.questions[0].answer, /数据可见性/u);
  assert.equal(parsed.unrecognized.length, 0);
  assert.ok(!parsed.warnings.some((warning) => warning.includes('未识别')));
});

test('“经历哪些阶段”仍是知识题，明确讲述个人经历才归为经历题', () => {
  assert.deepEqual([
    inferImportQuestionType('浏览器从输入 URL 到页面可交互，经历哪些关键阶段？'),
    inferImportQuestionType('请讲一次你处理线上故障的经历。'),
    inferImportQuestionType('描述一次跨团队推进问题的经历，你如何明确责任并跟踪结果？'),
  ], ['knowledge', 'experience', 'experience']);
});

test('明确的假设情景归为情景题，普通优化知识问法仍归为知识题', () => {
  assert.deepEqual([
    inferImportQuestionType('如果线上服务发生故障，你会如何定位并恢复？'),
    inferImportQuestionType('怎样让服务更稳定？'),
  ], ['scenario', 'knowledge']);
});

test('答案选项里的“用户”不会把普通知识题误判成情景题', () => {
  assert.deepEqual([
    inferImportQuestionType('操作系统的主要功能不包括\nA. 管理计算机资源\nB. 提供用户与计算机的接口\nC. 管理进程和文件\nD. 替代应用软件完成业务'),
    inferImportQuestionType('用户连续反馈页面无法打开，你会如何分层排查？'),
  ], ['knowledge', 'scenario']);
});

test('带具体用户反馈和权限处理动作的问法归为情景题', () => {
  assert.deepEqual([
    inferImportQuestionType('客户表示已重复提交材料，但系统仍显示缺失，你会怎样处理？'),
    inferImportQuestionType('遇到超出授权范围的退款要求，如何兼顾体验和规则？'),
  ], ['scenario', 'scenario']);
});

test('题型按具体情境和行动问法共同判断，避免把数学条件或概念比较误标为情景题', () => {
  assert.deepEqual([
    inferImportQuestionType('当 x 趋近于 0 时，函数 sin(x)/x 的极限是多少？'),
    inferImportQuestionType('请比较受控组件和非受控组件，并说明各自更适合什么场景？'),
    inferImportQuestionType('用户反馈页面首屏变慢，你会如何区分网络、资源体积和主线程问题？'),
    inferImportQuestionType('接口同时收到同一笔支付请求两次，如何避免重复入账？'),
    inferImportQuestionType('给药前发现患者腕带信息与医嘱不一致，你会怎么处理？'),
    inferImportQuestionType('交接班时发现关键观察记录缺失，你会如何补救？'),
    inferImportQuestionType('项目临近上线时，测试发现一个低频但影响资金安全的问题，你会如何决策？'),
  ], ['knowledge', 'knowledge', 'scenario', 'scenario', 'scenario', 'scenario', 'scenario']);
});

test('Markdown 选择题答案按全局题号映射，保留分类和选项', async () => {
  const text = await readFile(fixture('education-math.md'), 'utf8');
  const parsed = await parseDocument(new File([text], 'education-math.md', { type: 'text/markdown' }));

  assert.equal(parsed.questions.length, 3);
  assert.deepEqual(parsed.questions.map((question) => question.answer), ['参考答案：B', '参考答案：B', '参考答案：B']);
  assert.deepEqual([...new Set(parsed.questions.map((question) => question.category))], ['函数与极限', '线性代数']);
  assert.ok(parsed.questions[0].question.includes('D. 无穷大'));
});

test('CSV 与 TSV 跨学科资料保留题目、来源和章节分类', async () => {
  const cases = [
    { file: 'backend-database.csv', count: 4, categories: ['事务与索引', '查询优化', '安全与一致性'], duplicates: 1 },
    { file: 'healthcare-scenarios.tsv', count: 3, categories: ['患者安全', '临床沟通', '流程判断'] },
  ];

  for (const item of cases) {
    const text = await readFile(fixture(item.file), 'utf8');
    const parsed = await parseDocument(new File([text], item.file));
    assert.equal(parsed.questions.length, item.count, `${item.file} 的本机识别题数`);
    assert.ok(parsed.rawText?.trim(), `${item.file} 应保留供 AI 对照的原始文字`);
    assert.deepEqual([...new Set(parsed.questions.map((question) => question.category))].sort(), [...item.categories].sort(), `${item.file} 的章节分类`);
    assert.ok(parsed.questions.every((question) => question.question.length >= 4 && question.sourceExcerpt.trim()), `${item.file} 的每道题都应保留题干和来源摘录`);
    assert.equal(parsed.quality?.duplicates ?? 0, item.duplicates ?? 0, `${item.file} 的重复题计数`);
  }
});

test('HTML 表格 fixture 使用浏览器 DOMParser 验收', { skip: typeof DOMParser === 'undefined' }, async () => {
  const text = await readFile(fixture('customer-service.html'), 'utf8');
  const parsed = await parseDocument(new File([text], 'customer-service.html', { type: 'text/html' }));
  assert.equal(parsed.questions.length, 2);
  assert.deepEqual([...new Set(parsed.questions.map((question) => question.category))].sort(), ['权限边界', '投诉处理']);
});


test('DOCX 表格保留文件名、跨方向分类、题目答案与原文', { skip: typeof DOMParser === 'undefined' }, async () => {
  const bytes = await readFile(fixture('cross-domain-table.docx'));
  const parsed = await parseDocument(new File([bytes], 'cross-domain-table.docx'));

  assert.equal(parsed.title, 'cross-domain-table');
  assert.equal(parsed.questions.length, 3);
  assert.deepEqual([...new Set(parsed.questions.map((question) => question.category))].sort(), ['前端框架', '数据库', '团队协作']);
  assert.ok(parsed.questions.every((question) => question.question.length >= 4 && question.answer.length > 0 && question.sourceExcerpt.includes(question.question)));
  assert.equal(parsed.rawText?.split('\n').length, 4);
});

test('只有表格的 HTML 使用文件名作为资料名，且表格单元格不重复进入 AI 原文', { skip: typeof DOMParser === 'undefined' }, async () => {
  const text = '<table><tr><th>分类</th><th>题目</th><th>参考答案</th></tr><tr><td>前端框架</td><td>React 列表 key 为什么应保持稳定？</td><td>帮助 React 对应元素与数据项。</td></tr><tr><td>数据库</td><td>复合索引为什么遵循最左前缀规则？</td><td>索引按定义的列顺序组织。</td></tr></table>';
  const parsed = await parseDocument(new File([text], 'cross-domain-table.html', { type: 'text/html' }));

  assert.equal(parsed.title, 'cross-domain-table');
  assert.equal(parsed.questions.length, 2);
  assert.deepEqual([...new Set(parsed.questions.map((question) => question.category))].sort(), ['前端框架', '数据库']);
  assert.equal(parsed.rawText?.split('\n').length, 3);
});
