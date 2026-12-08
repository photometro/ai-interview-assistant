import { z } from 'zod';

const shortText = (max: number) => z.string().trim().min(1).max(max);

export const a2uiSelectionTaskSchema = z.enum([
  'core-principle', 'concept-list', 'causal-relation', 'ordered-process',
  'parallel-evidence', 'scenario-application', 'comparison-boundary', 'concept-network', 'conditional-branch',
]);

const selectionTaskBlock: Record<z.infer<typeof a2uiSelectionTaskSchema>, readonly string[]> = {
  'core-principle': ['callout'],
  'concept-list': ['checklist'],
  'causal-relation': ['relationship-map'],
  'ordered-process': ['steps'],
  'parallel-evidence': ['checklist'],
  'scenario-application': ['example'],
  'comparison-boundary': ['contrast', 'comparison-matrix'],
  'concept-network': ['relationship-map'],
  'conditional-branch': ['decision-tree'],
};

const learningSurfaceBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('callout'), title: shortText(48), body: shortText(420), tone: z.enum(['insight', 'caution', 'practice']).optional() }),
  z.object({ type: z.literal('steps'), title: shortText(48), items: z.array(z.object({ title: shortText(48), body: shortText(180), reason: shortText(140).optional(), signal: shortText(120).optional() })).min(2).max(4) }),
  z.object({ type: z.literal('example'), title: shortText(48), scenario: shortText(200), reasoning: shortText(220), takeaway: shortText(140).optional() }),
  z.object({ type: z.literal('decision-tree'), title: shortText(48), decision: shortText(140), branches: z.array(z.object({ condition: shortText(120), action: shortText(180), reason: shortText(120).optional() })).min(2).max(4), takeaway: shortText(140) }),
  z.object({ type: z.literal('contrast'), title: shortText(48), leftLabel: shortText(32), leftBody: shortText(180), rightLabel: shortText(32), rightBody: shortText(180) }),
  z.object({ type: z.literal('comparison-matrix'), title: shortText(48), criteria: z.array(shortText(32)).min(2).max(3), options: z.array(z.object({ label: shortText(32), values: z.array(shortText(160)).min(2).max(3) })).min(3).max(8) }),
  z.object({ type: z.literal('checklist'), title: shortText(48), items: z.array(shortText(140)).min(2).max(6) }),
  z.object({
    type: z.literal('relationship-map'), title: shortText(48), focus: shortText(140),
    nodes: z.array(z.object({ title: shortText(48), body: shortText(160) })).min(2).max(4),
    links: z.array(z.object({ from: z.number().int().min(0).max(3), to: z.number().int().min(0).max(3), label: shortText(32), reason: shortText(100).optional() })).min(1).max(4),
    takeaway: shortText(140),
  }).superRefine((block, context) => {
    block.links.forEach((link, index) => {
      if (link.from >= block.nodes.length || link.to >= block.nodes.length || link.from === link.to) {
        context.addIssue({ code: 'custom', path: ['links', index], message: '关系连接必须指向两个不同的有效节点。' });
      }
    });
  }),
]);

const learningPresentationBaseSchema = z.object({
  mode: z.literal('composition'),
  rationale: shortText(72),
  blocks: z.array(learningSurfaceBlockSchema).min(1).max(2),
  inferenceNote: shortText(180).optional(),
  selectionTask: a2uiSelectionTaskSchema.optional(),
});

function validatePresentation(presentation: z.infer<typeof learningPresentationBaseSchema>, context: z.RefinementCtx) {
  const types = presentation.blocks.map((block) => block.type);
  if (new Set(types).size !== types.length) {
    context.addIssue({ code: 'custom', path: ['blocks'], message: '两个讲解组件不能重复类型。' });
  }
  presentation.blocks.forEach((block, blockIndex) => {
    if (block.type !== 'comparison-matrix') return;
    block.options.forEach((option, optionIndex) => {
      if (option.values.length !== block.criteria.length) {
        context.addIssue({ code: 'custom', path: ['blocks', blockIndex, 'options', optionIndex, 'values'], message: '每个方案必须为所有比较维度提供对应内容。' });
      }
    });
  });
  if (presentation.selectionTask) {
    const expected = selectionTaskBlock[presentation.selectionTask];
    if (!expected.includes(presentation.blocks[0]?.type ?? '')) {
      context.addIssue({ code: 'custom', path: ['blocks', 0, 'type'], message: `认知任务 ${presentation.selectionTask} 的主组件必须为：${expected.join(' 或 ')}。` });
    }
  }
}

export const a2uiLearningPresentationSchema = learningPresentationBaseSchema.superRefine(validatePresentation);
export const a2uiGeneratedLearningPresentationSchema = learningPresentationBaseSchema.extend({ selectionTask: a2uiSelectionTaskSchema }).superRefine((presentation, context) => {
  validatePresentation(presentation, context);
  if (presentation.blocks.length !== 1) {
    context.addIssue({ code: 'custom', path: ['blocks'], message: '组件编排只保留一个主理解组件。' });
  }
});

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function text(value: unknown, max: number, fallback = ''): string {
  const result = typeof value === 'string' ? value.trim() : '';
  return (result || fallback).slice(0, max);
}

/** Keeps an AI-selected legacy learning format renderable while newer prompts migrate to composition. */
export function adaptLegacyLearningPresentation(value: unknown, explanation: string, answerStructure: string) {
  const raw = asRecord(value);
  if (!raw) return null;
  const rationale = text(raw.rationale, 72, '依据题目内容选择讲解方式。');
  let block: Record<string, unknown> | null = null;

  switch (raw.mode) {
    case 'sequence': {
      const items = Array.isArray(raw.items) ? raw.items.flatMap((entry) => {
        const item = asRecord(entry);
        const title = text(item?.title, 48);
        const body = text(item?.body, 180);
        return title && body ? [{ title, body, ...(text(item?.reason, 140) ? { reason: text(item?.reason, 140) } : {}), ...(text(item?.signal, 120) ? { signal: text(item?.signal, 120) } : {}) }] : [];
      }).slice(0, 4) : [];
      if (items.length >= 2) block = { type: 'steps', title: '按依赖关系理解', items };
      break;
    }
    case 'relationships': {
      const nodes = Array.isArray(raw.nodes) ? raw.nodes.flatMap((entry) => {
        const node = asRecord(entry);
        const title = text(node?.title, 48);
        const body = text(node?.body, 160);
        return title && body ? [{ title, body }] : [];
      }).slice(0, 4) : [];
      const links = Array.isArray(raw.relationships) ? raw.relationships.flatMap((entry) => {
        const link = asRecord(entry);
        const from = Number(link?.from);
        const to = Number(link?.to);
        const label = text(link?.label, 32);
        return Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to >= 0 && from < nodes.length && to < nodes.length && from !== to && label
          ? [{ from, to, label, ...(text(link?.reason, 100) ? { reason: text(link?.reason, 100) } : {}) }]
          : [];
      }).slice(0, 4) : [];
      if (nodes.length >= 2 && links.length) block = { type: 'relationship-map', title: '看清概念之间的关系', focus: text(raw.focus, 140, '这些概念共同解释了题目中的判断。'), nodes, links, takeaway: text(raw.takeaway, 140, explanation || answerStructure || '先说明各概念的作用，再说明它们如何衔接。') };
      break;
    }
    case 'example': {
      const scenario = text(raw.scenario, 200);
      const reasoning = text(raw.reasoning, 220);
      if (scenario && reasoning) block = { type: 'example', title: '放进具体场景理解', scenario, reasoning, ...(text(raw.takeaway, 140) ? { takeaway: text(raw.takeaway, 140) } : {}) };
      break;
    }
    case 'contrast': {
      const leftLabel = text(raw.leftLabel, 32);
      const leftBody = text(raw.leftBody, 180);
      const rightLabel = text(raw.rightLabel, 32);
      const rightBody = text(raw.rightBody, 180);
      if (leftLabel && leftBody && rightLabel && rightBody) block = { type: 'contrast', title: '对比概念的适用边界', leftLabel, leftBody, rightLabel, rightBody };
      break;
    }
    case 'checklist': {
      const items = Array.isArray(raw.items) ? raw.items.map((entry) => text(entry, 140)).filter(Boolean).slice(0, 6) : [];
      if (items.length >= 2) block = { type: 'checklist', title: '抓住并列判断条件', items };
      break;
    }
    case 'insight':
    case 'coach': {
      const body = text(raw.body, 420, [explanation, answerStructure].filter(Boolean).join('\n\n'));
      if (body) block = { type: 'callout', title: '先抓住本题的核心理解', body, tone: 'insight' };
      break;
    }
  }

  if (!block) {
    const body = text(explanation, 420, answerStructure);
    if (body) block = { type: 'callout', title: '先抓住本题的核心理解', body, tone: 'insight' };
  }
  if (!block) return null;
  return a2uiLearningPresentationSchema.safeParse({ mode: 'composition', rationale, blocks: [block] }).data ?? null;
}
