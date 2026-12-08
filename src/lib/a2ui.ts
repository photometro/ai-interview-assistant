export const A2UI_LEARNING_CATALOG_ID = 'https://ai-interview-assistant.local/catalogs/learning/v1';

export type A2UIBlock =
  | { type: 'callout'; title: string; body: string; tone?: 'insight' | 'caution' | 'practice' }
  | { type: 'steps'; title: string; items: Array<{ title: string; body: string; reason?: string; signal?: string }> }
  | { type: 'example'; title: string; scenario: string; reasoning: string; takeaway?: string }
  | { type: 'decision-tree'; title: string; decision: string; branches: Array<{ condition: string; action: string; reason?: string }>; takeaway: string }
  | { type: 'contrast'; title: string; leftLabel: string; leftBody: string; rightLabel: string; rightBody: string }
  | { type: 'comparison-matrix'; title: string; criteria: string[]; options: Array<{ label: string; values: string[] }> }
  | { type: 'checklist'; title: string; items: string[] }
  | { type: 'question'; title: string; body: string; intent?: string }
  | { type: 'prompt-choices'; title: string; body: string; choices: Array<{ label: string; prompt: string }> }
  | { type: 'relationship-map'; title: string; focus: string; nodes: Array<{ title: string; body: string }>; links: Array<{ from: number; to: number; label: string; reason?: string }>; takeaway: string }
  | { type: 'coach'; title: string; prompt: string; hint: string; takeaway?: string };

export type A2UILearningBlock = Extract<A2UIBlock, { type: 'callout' | 'steps' | 'example' | 'decision-tree' | 'contrast' | 'comparison-matrix' | 'checklist' | 'relationship-map' }>;
export type A2UISelectionTask = 'core-principle' | 'concept-list' | 'causal-relation' | 'ordered-process' | 'parallel-evidence' | 'scenario-application' | 'comparison-boundary' | 'concept-network' | 'conditional-branch';
export type A2UILearningPresentation = { mode: 'composition'; rationale: string; blocks: A2UILearningBlock[]; inferenceNote?: string; selectionTask?: A2UISelectionTask };

export const A2UI_LEARNING_CATALOG_INSTRUCTIONS = `
你是独立的 A2UI 学习组件编排器。核心讲解内容已经生成；你的工作是先判断本题的主要认知任务，再为它选择合适的受控组件。不要把所有题都退回 callout。
这是一份应用层编排 JSON，不是 A2UI wire message。客户端会把校验后的安全组件转换为 A2UI 1.0 消息，由官方 MessageProcessor 和项目 Catalog 渲染。只允许 catalog ${A2UI_LEARNING_CATALOG_ID} 中的八种理解组件，不得输出任意 HTML、CSS、脚本、测验、回忆题或对话。
返回结构：{"mode":"composition","selectionTask":"...","rationale":"...","blocks":[...],"inferenceNote":"可选"}。selectionTask 必须从下列任务中选一个，并且首个 block 必须与该任务匹配：
- core-principle -> callout：一个核心原理或单一判断。
- concept-list -> checklist：三个或更多并列、互相独立的概念或性质；若题目明确比较两个对象则改用 comparison-boundary。
- causal-relation -> relationship-map：将原因和结果作为两个节点呈现；多个概念之间必须有资料支持的因果、依赖或条件关系。
- ordered-process -> steps：资料给出了真实的处理顺序，或下一步由上一步结果决定。仅把并列对象按顺序写出来不算流程。
- parallel-evidence -> checklist：收集两个或更多可以并行核验的日志、配置、账号、设备或现象；不要压进一段 callout。
- conditional-branch -> decision-tree：根据不同检查结果或条件进入不同处理分支；分支之间不能被误写成所有人都要依次执行的线性步骤。每项条件和动作都必须有资料依据。
- scenario-application -> example：题目给出具体场景并要解释如何判断或行动；必须沿用题干场景，不可虚构人物、数字、环境或结果。如果实际认知任务是独立取证、有序流程或条件分支，则分别选择 parallel-evidence、ordered-process 或 conditional-branch。
- comparison-boundary -> contrast 或 comparison-matrix：比较、易混概念、取舍或适用边界；两个对象用 contrast，三个或更多并列方案用 comparison-matrix，不得为了套用双栏而漏掉方案。
- concept-network -> relationship-map：多个互相依赖的概念及其配合关系；单纯并列定义不要强行连线。
容易混淆的分类优先级：
- 题目直接问“什么是 X”或要求一句话解释单个概念，优先 core-principle + callout；即使解释中出现概念间关系，也不要因此自动升级为 concept-network。只有题目明确问多个概念如何配合、彼此如何衔接，才用 concept-network。
- causal-relation 用来解释一个明确结果为什么由某个因素导致，例如“为什么索引让查询更快但写入更慢”；concept-network 用来说明多项技术或职责分别是什么、如何协作，例如 DNS、TCP、TLS、HTTP 如何衔接。图上有连线不等于因果关系。
- 场景题若资料已经给出有先后依赖的处置步骤，且题目问“按什么顺序处理”，用 ordered-process + steps；若资料给出互斥条件与不同动作，则用 conditional-branch + decision-tree；若重点是把一个具体情境放入概念框架判断、但没有真实顺序或分支，则用 scenario-application + example。
- 题目强调“根据结果选择下一步”“若 A 则 B，否则 C”或多个互斥条件导向不同动作时，用 conditional-branch + decision-tree；如果所有人都按同一顺序经过每一步，则仍用 ordered-process + steps。
selectionTask 表达本题的讲解结构，不是问题里出现的关键词。先检查题目究竟要解释原理、组织有序行动、并列核验、对照边界、还原场景还是连起概念关系，再选任务和组件。三项以上独立证据不得选 core-principle 来规避 checklist；真实步骤不得只用 callout 复述成段落。
blocks 默认只放一个主组件。仅当第二个组件承担不同理解任务、且主组件无法承载时才加；不能重复总结。rationale 用一句话说明为什么这种结构有助理解。
字段：callout {type,title,body,tone?}；steps {type,title,items:[{title,body,reason?,signal?}]}；example {type,title,scenario,reasoning,takeaway?}；decision-tree {type,title,decision,branches:[{condition,action,reason?}],takeaway}；contrast {type,title,leftLabel,leftBody,rightLabel,rightBody}；comparison-matrix {type,title,criteria:[2–3 个比较维度],options:[{label,values:[与 criteria 一一对应]}]}；checklist {type,title,items}；relationship-map {type,title,focus,nodes:[{title,body}],links:[{from,to,label,reason?}],takeaway}。数组索引从 0 开始。comparison-matrix 只用于 3–8 个方案，且每个方案的 values 数量必须与 criteria 相同；超过 8 个方案不得截断或静默省略，当前组件无法完整承载时应明确说明需要分组复习；decision-tree 应包含 2–4 个互斥或可区分的条件分支；checklist 最多 6 项；并列概念或证据超过 6 项时，按题目相关性合并同类项，不能遗漏关键判断条件或补造事实。
事实只能来自题干、referenceAnswer 和 sourceExcerpt；讲解补充必须仍有资料依据。必要的一般化推论写在 inferenceNote，客户端会标记“AI 补充推论 · 建议核实”；没有推论则省略。所有块按既定字段输出。`;

type ComponentBase = { id: string };
export type A2UIComponent =
  | (ComponentBase & { component: 'LearningSurface'; title: string; children: string[]; description?: string; inferenceNote?: string })
  | (ComponentBase & { component: 'LearningCallout'; title: string; body: string; tone?: 'insight' | 'caution' | 'practice' })
  | (ComponentBase & { component: 'LearningSteps'; title: string; items: Array<{ title: string; body: string; reason?: string; signal?: string }> })
  | (ComponentBase & { component: 'LearningExample'; title: string; scenario: string; reasoning: string; takeaway?: string })
  | (ComponentBase & { component: 'LearningDecisionTree'; title: string; decision: string; branches: Array<{ condition: string; action: string; reason?: string }>; takeaway: string })
  | (ComponentBase & { component: 'LearningContrast'; title: string; leftLabel: string; leftBody: string; rightLabel: string; rightBody: string })
  | (ComponentBase & { component: 'LearningComparisonMatrix'; title: string; criteria: string[]; options: Array<{ label: string; values: string[] }> })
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

export function createLearningSurfaceDefinition(title: string, blocks: A2UIBlock[], surfaceId: string, description?: string, inferenceNote?: string): LearningSurfaceDefinition {
  const children = blocks.map((_, index) => `block_${index + 1}`);
  const blockComponents: A2UIComponent[] = blocks.map((block, index) => {
    const id = children[index];
    switch (block.type) {
      case 'callout': return { id, component: 'LearningCallout', title: block.title, body: block.body, tone: block.tone };
      case 'steps': return { id, component: 'LearningSteps', title: block.title, items: block.items };
      case 'example': return { id, component: 'LearningExample', title: block.title, scenario: block.scenario, reasoning: block.reasoning, takeaway: block.takeaway };
      case 'decision-tree': return { id, component: 'LearningDecisionTree', title: block.title, decision: block.decision, branches: block.branches, takeaway: block.takeaway };
      case 'contrast': return { id, component: 'LearningContrast', title: block.title, leftLabel: block.leftLabel, leftBody: block.leftBody, rightLabel: block.rightLabel, rightBody: block.rightBody };
      case 'comparison-matrix': return { id, component: 'LearningComparisonMatrix', title: block.title, criteria: block.criteria, options: block.options };
      case 'checklist': return { id, component: 'LearningChecklist', title: block.title, items: block.items };
      case 'question': return { id, component: 'LearningQuestion', title: block.title, body: block.body, intent: block.intent };
      case 'prompt-choices': return { id, component: 'LearningPromptChoices', title: block.title, body: block.body, choices: block.choices };
      case 'relationship-map': return { id, component: 'LearningRelationshipMap', title: block.title, focus: block.focus, nodes: block.nodes, links: block.links, takeaway: block.takeaway };
      case 'coach': return { id, component: 'LearningCoach', title: block.title, prompt: block.prompt, hint: block.hint, takeaway: block.takeaway };
    }
  });
  const components: A2UIComponent[] = [{ id: 'root', component: 'LearningSurface', title, children, description, ...(inferenceNote?.trim() ? { inferenceNote: inferenceNote.trim() } : {}) }, ...blockComponents];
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
