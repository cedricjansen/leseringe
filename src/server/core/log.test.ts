import { describe, expect, it } from 'vitest';
import { createLogger, errorFields, LOG_FIELDS } from './log.ts';

function capture() {
  const lines: string[] = [];
  return { lines, logger: createLogger((line) => lines.push(line)) };
}

describe('NFR-LOG-001: one structured line per entry', () => {
  it('writes JSON with time and level', () => {
    const { lines, logger } = capture();
    logger.info({ event: 'request', reqId: 'r1', method: 'GET', route: '/api/x/:id', status: 200, ms: 1.234 });
    expect(lines).toHaveLength(1);
    const entry = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
    expect(entry).toMatchObject({ level: 'info', event: 'request', reqId: 'r1', method: 'GET', route: '/api/x/:id', status: 200, ms: 1.2 });
    expect(entry['time']).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

describe('NFR-LOG-004: only allow-listed fields are written', () => {
  it('drops any other field, even when the types are bypassed', () => {
    const { lines, logger } = capture();
    logger.info({ event: 'request', email: 'anna@example.com', body: { password: 'x' }, ip: '203.0.113.9' } as never);
    const entry = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
    expect(Object.keys(entry).every((key) => (LOG_FIELDS as readonly string[]).includes(key))).toBe(true);
    expect(lines[0]).not.toMatch(/anna|password|203\.0\.113/);
  });

  it('never logs error messages, which may contain input', () => {
    const error = Object.assign(new TypeError('duplicate key: anna@example.com'), { code: '23505' });
    expect(errorFields(error)).toEqual({ errorType: 'TypeError', errorCode: '23505' });
    expect(errorFields({ code: 'line\nbreak' })).toEqual({ errorType: 'object' });
  });
});

describe('NFR-SEC-012: input cannot forge log lines', () => {
  it('keeps each entry on one line, whatever the text contains', () => {
    const { lines, logger } = capture();
    logger.info({ event: 'request', method: 'GET\n{"level":"error","event":"forged"}', route: '/x\r\ny' });
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toMatch(/[\r\n]/);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ event: 'request' });
  });

  it('shortens long text', () => {
    const { lines, logger } = capture();
    logger.info({ event: 'request', route: 'x'.repeat(5000) });
    expect((JSON.parse(lines[0] ?? '') as { route: string }).route).toHaveLength(120);
  });
});
