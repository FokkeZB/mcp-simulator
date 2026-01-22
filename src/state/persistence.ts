import fs from 'fs/promises';
import path from 'path';
import { Action, State, ActionExecutionResult } from '../types.js';
import Anthropic from '@anthropic-ai/sdk';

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

Return the numbers (1-${allActions.length}) of actions that would be DIRECTLY useful for accomplishing this job. Consider:
- Actions that provide necessary data (e.g., location, weather, status)
- Actions that perform the desired operations (e.g., turn on/off, set, lock/unlock)
- Only return actions that are ACTUALLY needed, not tangentially related

Return ONLY a JSON array of numbers, e.g., [1, 3, 7] or [] if none are relevant.
Return ONLY the JSON array, no explanation.`;

    const response = await this.client!.messages.create({
      model: process.env.CLAUDE_MODEL || 'claude-3-5-sonnet-20241022',
      max_tokens: 200,
      messages: [{ role: 'user', content: prompt }],
    });

    const textContent = response.content.find(block => block.type === 'text');
    if (!textContent || textContent.type !== 'text') {
      throw new Error('No text response from LLM');
    }

    // Parse the response
    let jsonText = textContent.text.trim();
    jsonText = jsonText.replace(/```json\n?/g, '').replace(/```\n?/g, '');
    const indices: number[] = JSON.parse(jsonText);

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
