import type { Request } from 'express';

// The one place the API decides who a client is: the address the request came from. Behind a
// proxy or load balancer, Express must be told to trust it (app.set('trust proxy', ...)) or every
// client looks like the proxy.
export function clientIdOf(request: Request): string {
  return `ip:${request.ip ?? request.socket.remoteAddress ?? 'unknown'}`;
}
