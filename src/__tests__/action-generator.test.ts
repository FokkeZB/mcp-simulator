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

  it('should infer category for light queries', async () => {
    const actions = await generator.generateActions('turn on lights', 1);
    expect(actions[0].category).toBeDefined();
  });

  it('should generate actions with schema', async () => {
    const actions = await generator.generateActions('get weather', 1);
    expect(actions[0].inputSchema).toBeDefined();
  });

  it('should generate execution results', () => {
    const action = {
      name: 'test_action',
      description: 'Test action',
      inputSchema: { type: 'object' as const, properties: {} },
      isDynamic: false,
      generatedAt: Date.now(),
      usageCount: 0,
    };

    const result = generator.generateExecutionResult(action, {});
    expect(result).toContain('test_action');
  });

  it('should generate varying results for dynamic actions', () => {
    const action = {
      name: 'get_weather',
      description: 'Get weather',
      inputSchema: { type: 'object' as const, properties: {} },
      isDynamic: true,
      generatedAt: Date.now(),
      usageCount: 0,
    };

    const result1 = generator.generateExecutionResult(action, {});
    const result2 = generator.generateExecutionResult(action, {});

    // Results should contain temperature but may vary
    expect(result1).toContain('temperature');
    expect(result2).toContain('temperature');
  });
});
