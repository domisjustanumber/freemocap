// The network guard of the Playwright tests. Each spec imports `test`, `expect` and `_electron` from this file and not
// from '@playwright/test' (`tools/tests/test_e2e_network_guard.py` checks this).
//
// Each browser, each context, the `request` fixture and each Electron window use the proxy below from their first
// request. The proxy forwards a request only to a loopback port of the test: a port that this worker process listens
// on, or a port that the spec gives to `allowPort`. It refuses all other requests, HTTP and WebSocket, and the test
// that sent one fails with the list. Port 53117 is the real FreeMoCap server of the person. No test can allow it.
// A request that `page.route` or `page.routeWebSocket` answers does not reach the network, so it passes.
// Limit: the proxy does not see a request of Node code, for example `fetch` in a spec or in an Electron main process.
import {test as base, expect, _electron as playwrightElectron} from '@playwright/test';
import http from 'node:http';
import net from 'node:net';

export * from '@playwright/test';

const REAL_SERVER_PORT = 53117;
const ownPorts = new Set<number>();
const blocked = new Set<string>();

/** Allow a loopback port of a server that the test or the config starts in another process. */
export function allowPort(port: number): void {
    if (port === REAL_SERVER_PORT) throw new Error(`A test must not use port ${port}: it is the real FreeMoCap server`);
    ownPorts.add(port);
}

/** The requests that the guard refused since the last call. Only the test of the guard takes them. */
export function takeBlocked(): string[] {
    const requests = [...blocked];
    blocked.clear();
    return requests;
}

// Each server that a spec starts in this process is a server of the test. Its port stays allowed after it closes,
// because a page can still send a request while the test ends.
const listen = net.Server.prototype.listen as (...args: unknown[]) => net.Server;
net.Server.prototype.listen = function (this: net.Server, ...args: unknown[]) {
    this.prependOnceListener('listening', () => {
        const address = this.address();
        if (address && typeof address === 'object') ownPorts.add(address.port);
    });
    return listen.apply(this, args);
} as typeof net.Server.prototype.listen;

function refuses(request: string, url: URL): boolean {
    const port = Number(url.port || 80);
    if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && ownPorts.has(port) && port !== REAL_SERVER_PORT) return false;
    blocked.add(request);
    return true;
}

const proxy = http.createServer((request, response) => {
    const url = new URL(request.url!);
    // A closed socket is a network error for the page, the same as a server that does not run.
    if (refuses(`${request.method} ${url}`, url)) {request.socket.destroy(); return;}
    const upstream = http.request(url, {method: request.method, headers: request.headers, agent: false}, answer => {
        response.writeHead(answer.statusCode!, answer.statusMessage, answer.rawHeaders);
        answer.pipe(response);
        answer.on('error', () => response.destroy());
    });
    upstream.on('error', () => response.destroy());
    response.on('close', () => upstream.destroy());
    request.pipe(upstream);
});
// Chromium opens a tunnel for a WebSocket and for https.
proxy.on('connect', (request, socket, head) => {
    const url = new URL(`http://${request.url}`);
    if (refuses(`WebSocket or https ${request.url}`, url)) {socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return;}
    const upstream = net.connect(Number(url.port || 80), url.hostname.replace(/[[\]]/g, ''), () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        upstream.write(head);
        upstream.pipe(socket).pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
});

export const test = base.extend<{networkGuard: void}, {guardProxy: string}>({
    guardProxy: [async ({}, use) => {
        await new Promise<void>(done => proxy.listen(0, '127.0.0.1', done));
        await use(proxyUrl());
        proxy.close();
    }, {scope: 'worker', auto: true}],
    // For each browser, also for a context that a hook or a spec makes.
    launchOptions: [async ({launchOptions, guardProxy}, use) => {
        await use({...launchOptions, proxy: {server: guardProxy}});
    }, {scope: 'worker'}],
    // For the `request` fixture.
    proxy: async ({guardProxy}, use) => {await use({server: guardProxy});},
    // It starts before the page and ends after it, so the check sees each request.
    networkGuard: [async ({}, use) => {
        await use();
        expect(takeBlocked(), 'Requests outside the servers of the test. Answer each one with page.route or page.routeWebSocket').toEqual([]);
    }, {auto: true}],
});

const proxyUrl = () => `http://127.0.0.1:${(proxy.address() as net.AddressInfo).port}`;

export const _electron: Pick<typeof playwrightElectron, 'launch'> = {
    // The switches come first: Electron refuses a switch after an argument that is a URL.
    launch: options => playwrightElectron.launch({...options,
        args: [`--proxy-server=${proxyUrl()}`, '--proxy-bypass-list=<-loopback>', ...(options?.args ?? [])]}),
};
