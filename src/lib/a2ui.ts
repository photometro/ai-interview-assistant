export const A2UI_LEARNING_CATALOG_ID = 'https://ai-interview-assistant.local/catalogs/learning/v2';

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

export type A2UISurface = {
  version: '1.0';
  createSurface: {
    surfaceId: string;
    catalogId: string;
    components: A2UIComponent[];
  };
};

export function createA2UISurface(title: string, blocks: A2UIBlock[], surfaceId: string, description?: string): A2UISurface {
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
  return { version: '1.0', createSurface: { surfaceId, catalogId: A2UI_LEARNING_CATALOG_ID, components } };
}
