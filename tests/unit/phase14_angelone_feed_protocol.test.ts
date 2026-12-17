import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSmartApiWebSocketHeaders,
  isSmartApiFeedRejectionMessage,
} from '../../backend/services/angelone/angelone-feed.service';

const session = {
  jwtToken: 'jwt-token-value',
  apiKey: 'api-key-value',
  clientCode: 'CLIENT123',
  feedToken: 'feed-token-value',
};

test('SmartAPI WebSocket handshake sends the raw JWT, not a Bearer-prefixed token', () => {
  const headers = buildSmartApiWebSocketHeaders(session);

  assert.equal(headers.Authorization, session.jwtToken);
  assert.equal(headers.Authorization.startsWith('Bearer '), false);
  assert.equal(headers['x-api-key'], session.apiKey);
  assert.equal(headers['x-client-code'], session.clientCode);
  assert.equal(headers['x-feed-token'], session.feedToken);
});

test('SmartAPI successful acknowledgement is not treated as a rejection', () => {
  assert.equal(
    isSmartApiFeedRejectionMessage(JSON.stringify({
      status: true,
      message: 'SUCCESS',
      errorcode: '',
    })),
    false,
  );
});

test('SmartAPI failed acknowledgement is classified without exposing its raw payload', () => {
  assert.equal(
    isSmartApiFeedRejectionMessage(JSON.stringify({
      status: false,
      message: 'Private broker diagnostic',
      errorcode: 'AB1234',
    })),
    true,
  );
});

test('SmartAPI heartbeat pong is not classified as a rejection', () => {
  assert.equal(isSmartApiFeedRejectionMessage('pong'), false);
});
