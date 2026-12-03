import assert from 'assert';
import { describe, it } from 'node:test';
import { parseClientMessage } from './protocol';

describe('room protocol', () => {
  it('parses react messages with known kinds', () => {
    const ok = parseClientMessage(JSON.stringify({ type: 'react', kind: 'suspicious' }));
    assert.deepStrictEqual(ok, { type: 'react', kind: 'suspicious' });

    const clap = parseClientMessage(JSON.stringify({ type: 'react', kind: 'clap' }));
    assert.deepStrictEqual(clap, { type: 'react', kind: 'clap' });
  });

  it('rejects unknown reaction kinds', () => {
    assert.strictEqual(parseClientMessage(JSON.stringify({ type: 'react', kind: 'wave' })), null);
    assert.strictEqual(parseClientMessage(JSON.stringify({ type: 'react' })), null);
  });
});
