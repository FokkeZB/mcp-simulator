import fs from 'fs/promises';
import path from 'path';
import { Action, State, ActionExecutionResult } from '../types.js';
import Anthropic from '@anthropic-ai/sdk';
import { DEFAULT_CLAUDE_MODEL } from '../constants.js';

const STATE_FILE = path.join(process.cwd(), 'state.json');

interface SerializedState {
  actions: Array<[string, Action]>;
  executionHistory: State['executionHistory'];
  actionStates?: Array<[string, any]>;
  internalTime?: number;
}

export class StateManager {
  private state: State;
  private client?: Anthropic;
  private internalTime: number | null = null;

  constructor() {
    this.state = {
      actions: new Map(),
      executionHistory: [],
      actionStates: new Map(),
    };

    // Initialize Anthropic client if API key is available
    if (process.env.ANTHROPIC_API_KEY) {
      this.client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
      console.error('[StateManager] ✓ Anthropic client initialized for LLM semantic search');
    } else {
      console.error('[StateManager] ⚠ ANTHROPIC_API_KEY not set, will use keyword matching only');
    }
  }

  async load(): Promise<void> {
    try {
      const data = await fs.readFile(STATE_FILE, 'utf-8');
      const parsed: SerializedState = JSON.parse(data);
      this.state.actions = new Map(parsed.actions);
      this.state.executionHistory = parsed.executionHistory;
      this.state.actionStates = new Map(parsed.actionStates || []);
      this.internalTime = parsed.internalTime ?? null;
    } catch (error) {
      // State file doesn't exist yet, start fresh
    }
  }

  async save(): Promise<void> {
    const serialized: SerializedState = {
      actions: Array.from(this.state.actions.entries()),
      executionHistory: this.state.executionHistory,
      actionStates: Array.from(this.state.actionStates.entries()),
      internalTime: this.internalTime ?? undefined,
    };
    await fs.writeFile(STATE_FILE, JSON.stringify(serialized, null, 2));
  }

  getCurrentTime(): number {
    return this.internalTime ?? Date.now();
  }

  isUsingInternalTime(): boolean {
    return this.internalTime !== null;
  }

  setInternalTime(time: number | null): void {
    this.internalTime = time;
  }

  advanceTime(milliseconds: number): number {
    if (this.internalTime === null) {
      this.internalTime = Date.now();
    }
    this.internalTime += milliseconds;
    return this.internalTime;
  }

  getActionState(stateKey: string): any {
    return this.state.actionStates.get(stateKey);
  }

  setActionState(stateKey: string, value: any): void {
    this.state.actionStates.set(stateKey, value);
  }

  addAction(action: Action): void {
    this.state.actions.set(action.name, action);
  }

  getAction(name: string): Action | undefined {
    return this.state.actions.get(name);
  }

  async searchActions(query: string): Promise<Action[]> {
    // Try LLM-based semantic search if available
    if (this.client && this.state.actions.size > 0) {
      try {
        console.error(`[StateManager] → Using LLM semantic search for job: "${query}"`);
        const results = await this.searchActionsWithLLM(query);
        console.error(`[StateManager] ← Found ${results.length} relevant action(s): ${results.map(a => a.name).join(', ')}`);
        return results;
      } catch (error) {
        console.error('[StateManager] ✗ LLM semantic search failed, falling back to keyword matching:', error);
      }
    }

    // Fallback to keyword matching
    console.error(`[StateManager] Using keyword matching for job: "${query}"`);
    return this.searchActionsKeyword(query);
  }

  private async searchActionsWithLLM(query: string): Promise<Action[]> {
    const allActions = Array.from(this.state.actions.values());

    // Build a list of actions for the LLM to review
    const actionsList = allActions.map((action, idx) =>
      `${idx + 1}. ${action.name} - ${action.description} (used ${action.usageCount} times)`
    ).join('\n');

    const prompt = `You are helping search for relevant actions to accomplish a user's job.

USER'S JOB: "${query}"

AVAILABLE ACTIONS:
${actionsList}

Please identify which actions would be DIRECTLY useful for accomplishing this job. Consider:
- Actions that provide necessary data (e.g., location, weather, status)
- Actions that perform the desired operations (e.g., turn on/off, set, lock/unlock)
- Only return actions that are ACTUALLY needed, not tangentially related

Please respond with a JSON array containing the numbers (1-${allActions.length}) of the relevant actions. Examples:
- [1, 3, 7] if actions 1, 3, and 7 are relevant
- [] if no actions are relevant
- [5] if only action 5 is relevant

You can format your response as a JSON array, optionally with brief explanation if needed.`;

    let response = await this.client!.messages.create({
      model: process.env.CLAUDE_MODEL || DEFAULT_CLAUDE_MODEL,
      max_tokens: 300,
      messages: [{ role: 'user', content: prompt }],
      system: 'You are a helpful assistant that analyzes action lists and returns JSON arrays. Always provide valid JSON in your response.',
    });

    // Handle refusal by retrying with a simpler prompt
    if (response.stop_reason === 'refusal' || !response.content || response.content.length === 0) {
      console.error('[StateManager] ⚠ LLM refused or returned empty response, retrying with simpler prompt...');

      const simplerPrompt = `Here is a list of available actions:

${actionsList}

Which of these actions (by number) would help accomplish this task: "${query}"?

Please respond with a JSON array of numbers, for example: [1, 3, 5] or [] if none are relevant.`;

      response = await this.client!.messages.create({
        model: process.env.CLAUDE_MODEL || DEFAULT_CLAUDE_MODEL,
        max_tokens: 300,
        messages: [{ role: 'user', content: simplerPrompt }],
      });
    }

    // Check if we still got nothing
    if (!response.content || response.content.length === 0) {
      console.error('[StateManager] ✗ LLM returned empty content array:', JSON.stringify(response, null, 2));
      throw new Error(`No content in LLM response. Stop reason: ${response.stop_reason}`);
    }

    const textContent = response.content.find(block => block.type === 'text');
    if (!textContent || textContent.type !== 'text') {
      console.error('[StateManager] ✗ No text block found. Response content:', JSON.stringify(response.content, null, 2));
      throw new Error(`No text response from LLM. Got ${response.content.length} block(s) of type(s): ${response.content.map(b => b.type).join(', ')}`);
    }

    // Parse the response - extract JSON array even if there's surrounding text
    let jsonText = textContent.text.trim();

    // Remove markdown code blocks
    jsonText = jsonText.replace(/```json\n?/g, '').replace(/```\n?/g, '');

    // Try to find a JSON array in the response
    const arrayMatch = jsonText.match(/\[[\s\S]*?\]/);
    if (arrayMatch) {
      jsonText = arrayMatch[0];
    }

    let indices: number[];
    try {
      indices = JSON.parse(jsonText);
      if (!Array.isArray(indices)) {
        console.error('[StateManager] ✗ LLM response is not an array:', jsonText);
        throw new Error('LLM response is not a JSON array');
      }
    } catch (parseError) {
      console.error('[StateManager] ✗ Failed to parse LLM response as JSON:', jsonText);
      console.error('[StateManager] ✗ Original response:', textContent.text);
      throw new Error(`Failed to parse LLM response: ${parseError instanceof Error ? parseError.message : String(parseError)}`);
    }

    // Return the selected actions
    return indices
      .filter(idx => idx >= 1 && idx <= allActions.length)
      .map(idx => allActions[idx - 1]);
  }

  private searchActionsKeyword(query: string): Action[] {
    const lowerQuery = query.toLowerCase();

    // Extract important keywords (nouns, verbs) from the job description
    // Remove common words that don't help with matching
    const stopWords = ['the', 'a', 'an', 'if', 'it', 'is', 'at', 'my', 'in', 'on', 'to', 'for', 'and', 'or', 'of'];
    const keywords = lowerQuery
      .split(/\s+/)
      .filter(k => k.length > 2 && !stopWords.includes(k));

    return Array.from(this.state.actions.values()).filter((action) => {
      const searchText = `${action.name} ${action.description}`.toLowerCase();

      // Match if ANY keyword is found in the action
      return keywords.some(keyword => searchText.includes(keyword));
    });
  }

  getAllActions(): Action[] {
    return Array.from(this.state.actions.values());
  }

  recordExecution(
    actionName: string,
    input: Record<string, unknown>,
    result: ActionExecutionResult
  ): void {
    this.state.executionHistory.push({
      actionName,
      input,
      result,
      timestamp: this.getCurrentTime(),
    });
  }

  getExecutionHistory(actionName?: string) {
    if (actionName) {
      return this.state.executionHistory.filter(
        (h) => h.actionName === actionName
      );
    }
    return this.state.executionHistory;
  }

  deleteAction(name: string): boolean {
    return this.state.actions.delete(name);
  }

  async clearAllState(): Promise<void> {
    this.state.actions.clear();
    this.state.executionHistory = [];
    this.state.actionStates.clear();
    this.internalTime = null;
    await this.save();
  }

  clearActionState(stateKey: string): boolean {
    return this.state.actionStates.delete(stateKey);
  }

  getAllActionStates(): Map<string, any> {
    return this.state.actionStates;
  }
}
