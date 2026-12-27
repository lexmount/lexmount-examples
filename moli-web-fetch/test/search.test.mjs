import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchResults } from '../server.mjs';

const result = { title: 'A', url: 'https://example.org/', snippet: 'sample' };
const event = (type, results = [result]) => ({ type: 'item.completed', item: { type: 'web_search', action: { type, query: 'example' }, results } });
const finish = { type: 'turn.completed', usage: { input_tokens: 37, output_tokens: 2, cached_input_tokens: 10 } };
test('search uses source records and counts cached input only once', () => {
  const found = searchResults([event('search'), { type: 'item.completed', item: { type: 'agent_message', text: 'fabricated' } }, finish]);
  assert.equal(found.tokens, 39);
  assert.match(found.text, /https:\/\/example.org\//);
  assert.doesNotMatch(found.text, /fabricated/);
});
test('no silent fallback or unverified search answers', () => {
  for (const events of [[event('open_page'), finish], [event('search'), event('find_in_page'), finish],
    [event('search', []), finish], [event('search')], [finish], [event('search', [{ url: 'file:///test' }]), finish]]) {
    assert.throws(() => searchResults(events));
  }
});
