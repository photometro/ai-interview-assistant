export const A2UI_LEARNING_CATALOG_ID = 'https://ai-interview-assistant.local/catalogs/learning/v1';

export type A2UIBlock =
  | { type: 'callout'; title: string; body: string; tone?: 'insight' | 'caution' | 'practice' }
  | { type: 'steps'; title: string; items: Array<{ title: string; body: string; reason?: string; signal?: string }> }
  | { type: 'example'; title: string; scenario: string; reasoning: string; takeaway?: string }
  | { type: 'contrast'; title: string; leftLabel: string; leftBody: string; rightLabel: string; rightBody: string }
  | { type: 'checklist'; title: string; items: string[] }
  | { type: 'question'; title: string; body: string; intent?: string }
  | { type: 'prompt-choices'; title: string; body: string; choices: Array<{ label: string; prompt: string }> }
  | { type: 'relationship-map'; title: string; focus: string; nodes: Array<{ title: string; body: string }>; links: Array<{ from: number; to: number; label: string; reason?: string }>; takeaway: string }
  | { type: 'coach'; title: string; prompt: string; hint: string; takeaway?: string };

export type A2UILearningBlock = Extract<A2UIBlock, { type: 'callout' | 'steps' | 'example' | 'contrast' | 'checklist' | 'relationship-map' }>;
export type A2UILearningPresentation = { mode: 'composition'; rationale: string; blocks: A2UILearningBlock[] };

export const A2UI_LEARNING_CATALOG_INSTRUCTIONS = `
AI 只负责从项目的受限理解组件目录中选择并编写一份学习展示方案；这份 JSON 是应用层方案，不是 A2UI 协议消息。客户端会把校验后的方案转换为 A2UI 1.0 消息，由官方 MessageProcessor 和项目自有 Catalog 渲染。
理解卡组件目录（${A2UI_LEARNING_CATALOG_ID}）：理解主线的 presentation 必须使用 {"mode":"composition","rationale":"...","blocks":[...]}。blocks 只能选 1 或 2 个不同类型，按阅读顺序排列；先放能建立理解的主组件，第二个组件仅在补足另一种认知方式时添加。内容短、具体、互不重复。禁止在理解卡中输出提问、测试、主动回忆、AI 对话或任意 HTML/CSS/脚本；不确定时只用一个 callout。
可用组件与字段：
- callout: {"type":"callout","title":"...","body":"...","tone":"insight|caution|practice"}，解释核心判断或原因。
- steps: {"type":"steps","title":"...","items":[{"title":"...","body":"...","reason":"...","signal":"..."}, ...]}，仅用于真实有先后依赖的流程，2–4 项。
- relationship-map: {"type":"relationship-map","title":"...","focus":"...","nodes":[{"title":"...","body":"..."}, ...],"links":[{"from":0,"to":1,"label":"...","reason":"..."}],"takeaway":"..."}，用于资料明确支持的因果、依赖或分支关系，2–4 个节点，索引从 0 开始。
- example: {"type":"example","title":"...","scenario":"...","reasoning":"...","takeaway":"..."}，例子必须能由本题资料支持，不添加无依据事实。
- contrast: {"type":"contrast","title":"...","leftLabel":"...","leftBody":"...","rightLabel":"...","rightBody":"..."}，用于澄清易混概念或适用边界。
- checklist: {"type":"checklist","title":"...","items":["...","..."]}，用于并列、彼此独立的判断条件，不得伪装成流程或记忆测试。
每个块必须严格符合这些字段，不得自行发明组件类型或额外字段。`;

type ComponentBase = { id: string };
export type A2UIComponent =
  | (ComponentBase & { component: 'LearningSurface'; title: string; children: string[]; description?: string })
  | (ComponentBase & { component: 'LearningCallout'; title: string; body: string; tone?: 'insight' | 'caution' | 'practice' })
  | (ComponentBase & { component: 'LearningSteps'; title: string; items: Array<{ title: string; body: string; reason?: string; signal?: string }> })
  | (ComponentBase & { component: 'LearningExample'; title: string; scenario: string; reasoning: string; takeaway?: string })
  | (ComponentBase & { component: 'LearningContrast'; title: string; leftLabel: string; leftBody: string; rightLabel: string; rightBody: string })
  | (ComponentBase & { component: 'LearningChecklist'; title: string; items: string[] })
  | (ComponentBase & { component: 'LearningQuestion'; title: string; body: string; intent?: string })
  | (ComponentBase & { component: 'LearningPromptChoices'; title: string; body: string; choices: Array<{ label: string; prompt: string }> })
  | (ComponentBase & { component: 'LearningRelationshipMap'; title: string; focus: string; nodes: Array<{ title: string; body: string }>; links: Array<{ from: number; to: number; label: string; reason?: string }>; takeaway: string })
  | (ComponentBase & { component: 'LearningCoach'; title: string; prompt: string; hint: string; takeaway?: string });

/**
 * App-level, validated learning plan. It is deliberately not called an A2UI
 * message: the client serializes this safe plan into official A2UI 1.0
 * createSurface messages and lets MessageProcessor validate/build the surface.
 */
export type LearningSurfaceDefinition = {
  surfaceId: string;
  catalogId: string;
  title: string;
  description?: string;
  components: A2UIComponent[];
};

/** Backwards-compatible app-level name; this is not an A2UI wire message. */
export type A2UISurface = LearningSurfaceDefinition;

export function createLearningSurfaceDefinition(title: string, blocks: A2UIBlock[], surfaceId: string, description?: string): LearningSurfaceDefinition {
  const children = blocks.map((_, index) => `block_${index + 1}`);
  const blockComponents: A2UIComponent[] = blocks.map((block, index) => {
    const id = children[index];
    switch (block.type) {
      case 'callout': return { id, component: 'LearningCallout', title: block.title, body: block.body, tone: block.tone };
      case 'steps': return { id, component: 'LearningSteps', title: block.title, items: block.items };
      case 'example': return { id, component: 'LearningExample', title: block.title, scenario: block.scenario, reasoning: block.reasoning, takeaway: block.takeaway };
      case 'contrast': return { id, component: 'LearningContrast', title: block.title, leftLabel: block.leftLabel, leftBody: block.leftBody, rightLabel: block.rightLabel, rightBody: block.rightBody };
      case 'checklist': return { id, component: 'LearningChecklist', title: block.title, items: block.items };
      case 'question': return { id, component: 'LearningQuestion', title: block.title, body: block.body, intent: block.intent };
      case 'prompt-choices': return { id, component: 'LearningPromptChoices', title: block.title, body: block.body, choices: block.choices };
      case 'relationship-map': return { id, component: 'LearningRelationshipMap', title: block.title, focus: block.focus, nodes: block.nodes, links: block.links, takeaway: block.takeaway };
      case 'coach': return { id, component: 'LearningCoach', title: block.title, prompt: block.prompt, hint: block.hint, takeaway: block.takeaway };
    }
  });
  const components: A2UIComponent[] = [{ id: 'root', component: 'LearningSurface', title, children, description }, ...blockComponents];
  return { surfaceId, catalogId: A2UI_LEARNING_CATALOG_ID, title, description, components };
}

/** @deprecated Use createLearningSurfaceDefinition; conversion to A2UI 1.0 happens in the renderer. */
export const createA2UISurface = createLearningSurfaceDefinition;

export function createOfflineLearningSurface(question: { id?: string; question?: string; answer?: string; sourceExcerpt?: string }): A2UISurface {
  const excerpt = question.sourceExcerpt?.trim() ?? '';
  const answer = question.answer?.trim() ?? '';
  const material = excerpt || answer;
  const materialLabel = excerpt ? '原资料摘录' : '题库参考内容';
  return createLearningSurfaceDefinition('本地资料', [{
    type: 'callout',
    title: material ? '把资料和题干对应起来' : '题库暂未保存参考资料',
    body: material
      ? `题目：${question.question ?? ''}\n\n${materialLabel}：\n${material}\n\n阅读时留意：这段资料在回答题干中的哪个问题，依据是什么。`
      : '当前题库只保存了题干，没有原文摘录或参考内容。可以先阅读并理解题目；补充资料后，这里会展示本地可用的参考内容。',
    tone: 'insight',
  }], `${question.id ?? 'question'}-offline-learning`, 'AI 未启用或尚未就绪时，先用题库已有资料理解题目；这里不要求先回想或自测。');
}
