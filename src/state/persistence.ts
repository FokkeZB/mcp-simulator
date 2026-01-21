import fs from 'fs/promises';
import path from 'path';
import { Action, State, ActionExecutionResult } from '../types.js';

const STATE_FILE = path.join(process.cwd(), 'state.json');

interface SerializedState {
  actions: Array<[string, Action]>;
  executionHistory: State['executionHistory'];
}

export class StateManager {
  private state: State;

  constructor() {
    this.state = {
      actions: new Map(),
      executionHistory: [],
    };
  }

  async load(): Promise<void> {
    try {
      const data = await fs.readFile(STATE_FILE, 'utf-8');
      const parsed: SerializedState = JSON.parse(data);
      this.state.actions = new Map(parsed.actions);
      this.state.executionHistory = parsed.executionHistory;
    } catch (error) {
      // State file doesn't exist yet, start fresh
    }
  }

  async save(): Promise<void> {
    const serialized: SerializedState = {
      actions: Array.from(this.state.actions.entries()),
      executionHistory: this.state.executionHistory,
    };
    await fs.writeFile(STATE_FILE, JSON.stringify(serialized, null, 2));
  }

  addAction(action: Action): void {
    this.state.actions.set(action.name, action);
  }

  getAction(name: string): Action | undefined {
    return this.state.actions.get(name);
  }

  searchActions(query: string): Action[] {
    const lowerQuery = query.toLowerCase();
    return Array.from(this.state.actions.values()).filter(
      (action) =>
        action.name.toLowerCase().includes(lowerQuery) ||
        action.description.toLowerCase().includes(lowerQuery) ||
        action.category?.toLowerCase().includes(lowerQuery)
    );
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
      timestamp: Date.now(),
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
    await this.save();
  }
}
