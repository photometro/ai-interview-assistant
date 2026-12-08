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

test('“经历哪些阶段”仍是知识题，明确讲述个人经历才归为经历题', () => {
  assert.deepEqual([
    inferImportQuestionType('浏览器从输入 URL 到页面可交互，经历哪些关键阶段？'),
    inferImportQuestionType('请讲一次你处理线上故障的经历。'),
  ], ['knowledge', 'experience']);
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
