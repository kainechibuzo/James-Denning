// Test the chat stop button fix: Stop button in input area, not in thinking row
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

test('ChatPanel stop button is in input area, not in thinking header', () => {
  const chat = readFileSync('src/features/chat/ChatPanel.tsx', 'utf-8');

  // The old Stop button in the thinking header should be removed
  assert.ok(!chat.includes('icon={Square} className="ml-auto" onClick={onStop}'),
    'Stop button should not be in ChatJobCard thinking header');

  // The old Stop button in the streaming message header should be removed
  assert.ok(!chat.includes('setStopping(jobId)'),
    'Should not use setStopping for header Stop buttons');

  // The new Stop button should be in the input area, replacing the send button
  assert.match(chat, /aria-label="Stop current response"/,
    'Stop button should have aria-label in input area');

  // The Stop button should call jobCancel directly
  assert.match(chat, /jobCancel.*jobId/,
    'Stop button should call jobCancel');
});

test('ChatPanel removes unused stopping state and Confirm dialog', () => {
  const chat = readFileSync('src/features/chat/ChatPanel.tsx', 'utf-8');

  // The stopping state should be removed
  assert.ok(!chat.includes('const [stopping, setStopping]'),
    'stopping state should be removed');

  // The Stop confirmation dialog should be removed
  assert.ok(!chat.includes('title="Stop this run?"'),
    'Stop confirmation dialog should be removed');

  // Confirm import should be removed if no longer used
  assert.ok(!chat.includes('Confirm,'),
    'Confirm import should be removed');
});

test('ChatPanel onStop prop removed from ChatJobCard', () => {
  const chat = readFileSync('src/features/chat/ChatPanel.tsx', 'utf-8');

  // ChatJobCard should not have onStop prop
  assert.ok(!chat.includes('onStop: () => void'),
    'ChatJobCard should not have onStop prop');

  // The call site should not pass onStop
  assert.ok(!chat.includes('onStop={() => setStopping(jobId)}'),
    'Call site should not pass onStop');
});

test('Specialists notice uses info tone for standby messages', () => {
  const spec = readFileSync('src/features/Specialists.tsx', 'utf-8');

  // Should use info tone for standby/idle/waiting messages
  assert.match(spec, /tone=\{.*standby.*info.*\}/,
    'Should use info tone for standby messages');

  // Should still use warn tone for credit/limit issues
  assert.match(spec, /tone=.*warn.*credit/,
    'Should use warn tone for credit issues');
});

test('ChatPanel stop button has correct visual styling', () => {
  const chat = readFileSync('src/features/chat/ChatPanel.tsx', 'utf-8');

  // Stop button should be a circle (rounded-full) with red background
  assert.match(chat, /rounded-full bg-bad text-white/,
    'Stop button should be circular with red background');

  // Stop button should have Square icon filled white
  assert.match(chat, /Square size=\{15\} fill="white"/,
    'Stop button should have filled white Square icon');
});
