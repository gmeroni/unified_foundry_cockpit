import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { POST } from './route.ts';
import { MAX_REPORT_BYTES } from './summarise.ts';

function post(body: string, type: string): NextRequest {
  return new Request('http://localhost/api/csp-report', {
    method: 'POST',
    headers: { 'content-type': type },
    body,
  }) as unknown as NextRequest;
}

afterEach(() => vi.restoreAllMocks());

describe('POST /api/csp-report', () => {
  it('logs one scrubbed line for a Reporting API payload and answers 204', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const payload = [
      {
        type: 'csp-violation',
        url: 'https://app.example/contract?client=secret',
        body: {
          effectiveDirective: 'script-src-elem',
          blockedURL: 'https://evil.example/x.js?q=1',
          sample: 'a'.repeat(100),
        },
      },
    ];
    const res = await POST(post(JSON.stringify(payload), 'application/reports+json'));
    expect(res.status).toBe(204);
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0]?.[0]);
    expect(line).toContain('script-src-elem');
    expect(line).toContain('blocked=https://evil.example ');
    expect(line).toContain('doc=/contract');
    expect(line).not.toContain('secret');
    expect(line).not.toContain('x.js');
    expect(line).not.toContain('a'.repeat(41));
  });

  it('accepts the legacy application/csp-report shape', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const body = {
      'csp-report': {
        'violated-directive': 'style-src',
        'blocked-uri': 'inline',
        'document-uri': 'https://a.example/x?y=1',
      },
    };
    const res = await POST(post(JSON.stringify(body), 'application/csp-report'));
    expect(res.status).toBe(204);
    expect(String(warn.mock.calls[0]?.[0])).toContain('blocked=inline doc=/x');
  });

  it('refuses other content types and oversize bodies', async () => {
    expect((await POST(post('{}', 'application/json'))).status).toBe(415);
    const big = JSON.stringify([{ body: { sample: 'x'.repeat(MAX_REPORT_BYTES) } }]);
    expect((await POST(post(big, 'application/reports+json'))).status).toBe(413);
  });

  it('logs one line for a directive that carries a newline', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const payload = [
      {
        body: {
          effectiveDirective: 'script-src\n[csp] forged',
          blockedURL: 'x\ny',
          sample: 'a\nb',
        },
      },
    ];
    await POST(post(JSON.stringify(payload), 'application/reports+json'));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).not.toMatch(/[\n\r]/);
  });

  it('exports no handler for GET', async () => {
    const mod = (await import('./route.ts')) as Record<string, unknown>;
    expect(mod['GET']).toBeUndefined();
  });

  it('exports only what a route file may, so next build type-checks it', async () => {
    // Next's route-type check refuses any other export of route.ts; helpers
    // live in ./summarise.ts.
    const mod = (await import('./route.ts')) as Record<string, unknown>;
    expect(Object.keys(mod).sort()).toEqual(['POST']);
  });

  it('drops malformed JSON without erroring', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await POST(post('{nope', 'application/csp-report'))).status).toBe(204);
    expect(warn).not.toHaveBeenCalled();
  });
});
