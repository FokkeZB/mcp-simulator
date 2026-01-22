import { describe, it, expect } from 'vitest';
import { ActionGenerator } from '../generator/action-generator.js';

describe('ActionGenerator', () => {
  const generator = new ActionGenerator();

  it('should generate actions for a query', async () => {
    const actions = await generator.generateActions('control lights', 3);
    expect(actions).toHaveLength(3);
    expect(actions[0]).toHaveProperty('name');
    expect(actions[0]).toHaveProperty('description');
    expect(actions[0]).toHaveProperty('inputSchema');
  });

  it('should generate actions with schema', async () => {
    const actions = await generator.generateActions('get weather', 1);
    expect(actions[0].inputSchema).toBeDefined();
  });
});
