import { readTextOptOutToken, textOptOut, textOptOutToken } from '../../src/platform/text-opt-out';

describe('short unsubscribe links in texts', () => {
  const ids = ['65f1c2a4b7d8e9f001122334', '000000000000000000000001', 'ffffffffffffffffffffffff'];

  it('reads back who a token is for and which texts it stops', () => {
    for (const userId of ids) {
      for (const kind of ['marketing', 'alerts'] as const) {
        const token = textOptOutToken(userId, kind);
        expect(token).toMatch(/^[0-9A-Za-z]{27}$/);
        expect(readTextOptOutToken(token)).toEqual({ userId, kind });
      }
    }
  });

  it('refuses a token that was changed, cut short or made for the other kind of text', () => {
    const token = textOptOutToken(ids[0], 'marketing');
    for (let i = 0; i < token.length; i++) {
      const changed = token.slice(0, i) + (token[i] === 'a' ? 'b' : 'a') + token.slice(i + 1);
      expect(readTextOptOutToken(changed)).toBeNull();
    }
    for (const bad of ['', 'm', token.slice(0, -1), `${token}0`, `m${'z'.repeat(26)}`, `${token.slice(0, -1)}-`]) {
      expect(readTextOptOutToken(bad)).toBeNull();
    }
  });

  it('adds the same length to every text', () => {
    expect(new Set(ids.map((id) => textOptOut(id, 'marketing').length)).size).toBe(1);
    expect(textOptOut(ids[0], 'alerts')).toBe(` Unsubscribe: http://localhost:3000/u/${textOptOutToken(ids[0], 'alerts')}`);
  });
});
