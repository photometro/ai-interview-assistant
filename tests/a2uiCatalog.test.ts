import assert from 'node:assert/strict';
import test from 'node:test';
import { createLearningSurfaceDefinition, createOfflineLearningSurface, type A2UIBlock } from '../src/lib/a2ui.ts';
import { resolveLearningPresentation } from '../src/lib/learningPresentation.ts';
import type { LearningPackage } from '../src/lib/api.ts';
import { a2uiGeneratedLearningPresentationSchema } from '../server/a2uiCatalog.ts';

const contrast = {
  type: 'contrast', title: '两种方式', leftLabel: 'A', leftBody: '方式 A', rightLabel: 'B', rightBody: '方式 B',
};
const matrix: Extract<A2UIBlock, { type: 'comparison-matrix' }> = {
  type: 'comparison-matrix', title: '三种方法', criteria: ['适用条件', '特点'], options: [
    { label: '方法 A', values: ['条件 A', '特点 A'] },
    { label: '方法 B', values: ['条件 B', '特点 B'] },
    { label: '方法 C', values: ['条件 C', '特点 C'] },
  ],
};

const blockForTask: Record<string, Record<string, unknown>> = {
  'core-principle': { type: 'callout', title: '核心原理', body: '单一判断。' },
  'concept-list': { type: 'checklist', title: '概念清单', items: ['概念 A', '概念 B'] },
  'causal-relation': { type: 'relationship-map', title: '因果关系', focus: '原因产生结果。', nodes: [{ title: '原因', body: '原因描述' }, { title: '结果', body: '结果描述' }], links: [{ from: 0, to: 1, label: '导致' }], takeaway: '结果由原因引起。' },
  'ordered-process': { type: 'steps', title: '处理流程', items: [{ title: '第一步', body: '先核对。' }, { title: '第二步', body: '再处理。' }] },
  'parallel-evidence': { type: 'checklist', title: '并行核验', items: ['日志', '配置'] },
  'scenario-application': { type: 'example', title: '场景应用', scenario: '一个具体场景。', reasoning: '依据资料逐项应用。' },
  'comparison-boundary': contrast,
  'concept-network': { type: 'relationship-map', title: '概念关系', focus: '概念相互配合。', nodes: [{ title: '概念 A', body: '作用 A' }, { title: '概念 B', body: '作用 B' }], links: [{ from: 0, to: 1, label: '配合' }], takeaway: '两者共同发挥作用。' },
  'conditional-branch': { type: 'decision-tree', title: '条件判断', decision: '先检查条件。', branches: [{ condition: '条件 A', action: '执行 A' }, { condition: '条件 B', action: '执行 B' }], takeaway: '条件决定处理方式。' },
};

function presentation(selectionTask: string, block: Record<string, unknown>) {
  return { mode: 'composition', selectionTask, rationale: '依据题目认知任务选择组件。', blocks: [block] };
}

test('九种认知任务都能通过对应的主组件校验', () => {
  for (const [selectionTask, block] of Object.entries(blockForTask)) {
    const result = a2uiGeneratedLearningPresentationSchema.safeParse(presentation(selectionTask, block));
    assert.equal(result.success, true, `${selectionTask} 应通过组件映射校验`);
  }
});

test('两个对象继续使用 contrast，三个方案可以使用 comparison-matrix', () => {
  assert.equal(a2uiGeneratedLearningPresentationSchema.safeParse(presentation('comparison-boundary', contrast)).success, true);
  assert.equal(a2uiGeneratedLearningPresentationSchema.safeParse(presentation('comparison-boundary', matrix)).success, true);
});

test('comparison-matrix 保留五个和八个方案，不在界面契约中静默截断', () => {
  for (const count of [5, 8]) {
    const multiOptionMatrix = {
      ...matrix,
      options: Array.from({ length: count }, (_, index) => ({
        label: `方案 ${index + 1}`,
        values: [`条件 ${index + 1}`, `特点 ${index + 1}`],
      })),
    };
    const result = a2uiGeneratedLearningPresentationSchema.safeParse(presentation('comparison-boundary', multiOptionMatrix));
    assert.equal(result.success, true, `${count} 个方案应保留在比较矩阵中`);
    if (result.success) assert.equal(result.data.blocks[0]?.type === 'comparison-matrix' ? result.data.blocks[0].options.length : 0, count);
  }
});

test('超过矩阵承载上限时明确校验失败，不接受部分矩阵', () => {
  const tooMany = {
    ...matrix,
    options: Array.from({ length: 9 }, (_, index) => ({
      label: `方案 ${index + 1}`,
      values: [`条件 ${index + 1}`, `特点 ${index + 1}`],
    })),
  };
  assert.equal(a2uiGeneratedLearningPresentationSchema.safeParse(presentation('comparison-boundary', tooMany)).success, false);
});

test('comparison-matrix 不允许遗漏任何方案的比较维度', () => {
  const incomplete = structuredClone(matrix);
  incomplete.options[1].values.pop();
  const result = a2uiGeneratedLearningPresentationSchema.safeParse(presentation('comparison-boundary', incomplete));
  assert.equal(result.success, false);
});

test('比较任务不能用无关主组件规避组件选择', () => {
  const result = a2uiGeneratedLearningPresentationSchema.safeParse(presentation('comparison-boundary', blockForTask['core-principle']));
  assert.equal(result.success, false);
});

test('comparison-matrix 会序列化为受控 A2UI Catalog 组件', () => {
  const surface = createLearningSurfaceDefinition('本题理解', [matrix], 'matrix-test');
  assert.equal(surface.components[1]?.component, 'LearningComparisonMatrix');
  assert.deepEqual((surface.components[1] as { criteria: string[] }).criteria, ['适用条件', '特点']);
});

test('客户端保留 3–8 个比较对象，并对超限或不完整矩阵整体回退', () => {
  const makePack = (blocks: unknown[]) => ({
    version: 1 as const, source: 'ai' as const, generatedAt: '', reviewed: false, requiresReview: true,
    purpose: '比较不同方案。', explanation: '保留资料中的原始解释。', answerStructure: '', keyPoints: [],
    quiz: null, variant: null, suggestedAnswer: '',
    presentation: { mode: 'composition', rationale: '按对象比较。', selectionTask: 'comparison-boundary', blocks },
  }) as unknown as LearningPackage;

  for (const count of [3, 8]) {
    const supported = { ...matrix, options: Array.from({ length: count }, (_, index) => ({ label: `方案 ${index + 1}`, values: [`条件 ${index + 1}`, `特点 ${index + 1}`] })) };
    const result = resolveLearningPresentation(makePack([supported]));
    assert.equal(result.mode, 'composition');
    if (result.mode === 'composition') {
      assert.equal(result.blocks[0]?.type, 'comparison-matrix');
      if (result.blocks[0]?.type === 'comparison-matrix') assert.equal(result.blocks[0].options.length, count);
    }
  }

  const unsupported = { ...matrix, options: Array.from({ length: 9 }, (_, index) => ({ label: `方案 ${index + 1}`, values: [`条件 ${index + 1}`, `特点 ${index + 1}`] })) };
  const result = resolveLearningPresentation(makePack([unsupported, { type: 'callout', title: '额外说明', body: '不应让这个块掩盖缺失的比较对象。' }]));
  assert.equal(result.mode, 'insight');
  if (result.mode === 'insight') assert.match(result.body, /保留资料中的原始解释/u);
});

test('无 AI 时的本地理解卡优先展示题目原文摘录', () => {
  const surface = createOfflineLearningSurface({
    id: 'offline-source-test',
    question: '如何核对部署结果？',
    answer: '参考答案中有另一段内容。',
    sourceExcerpt: '先检查服务状态，再访问健康检查地址。',
  });
  const callout = surface.components[1];
  assert.equal(callout?.component, 'LearningCallout');
  if (callout?.component === 'LearningCallout') {
    assert.match(callout.body, /如何核对部署结果/u);
    assert.match(callout.body, /原资料摘录/u);
    assert.match(callout.body, /健康检查地址/u);
    assert.doesNotMatch(callout.body, /参考答案中有另一段内容/u);
  }
});

test('没有题目资料时仍显示本地模式提示，不会出现空卡片', () => {
  const surface = createOfflineLearningSurface({ id: 'offline-empty-test', question: '什么是幂等？' });
  const callout = surface.components[1];
  assert.equal(callout?.component, 'LearningCallout');
  if (callout?.component === 'LearningCallout') assert.match(callout.body, /题干，没有原文摘录或参考内容/u);
});
