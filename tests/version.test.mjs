import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  VERSION_ROUTE, VERSION_URLS, compareVersions, createVersionService, isNewerVersion,
  loadCurrentVersion, registerVersionRoute,
} from '../lib/version.js';

const packageVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

function registryResponse(version, ok = true) {
  return { ok, async json() { return { version }; } };
}

test('当前版本读取自安装的 package.json，默认检查官方 npm 与镜像源', () => {
  assert.equal(loadCurrentVersion(), packageVersion);
  assert.deepEqual(VERSION_URLS, [
    'https://registry.npmjs.org/dsh-plugin-zhouyi/latest',
    'https://registry.npmmirror.com/dsh-plugin-zhouyi/latest',
  ]);
});

test('SemVer 比较支持补丁、预发布和构建元数据', () => {
  assert.equal(compareVersions('1.0.1', '1.0.0'), 1);
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
  assert.equal(compareVersions('v1.2.3+build.5', '1.2.3'), 0);
  assert.equal(compareVersions('1.0.0', '1.0.0-rc.1'), 1);
  assert.equal(compareVersions('1.0.0-beta.2', '1.0.0-beta.10'), -1);
  assert.equal(compareVersions('1.0.0-alpha', '1.0.0-alpha.1'), -1);
  assert.equal(compareVersions('1.0.0-alpha.1', '1.0.0-alpha.beta'), -1);
  assert.equal(compareVersions('not-a-version', '1.0.0'), null);
  assert.equal(isNewerVersion('2.0.0', '1.99.99'), true);
  assert.equal(isNewerVersion('1.0.0', '1.0.0'), false);
  assert.equal(isNewerVersion('0.9.9', '1.0.0'), false);
  assert.equal(isNewerVersion('1.0.1', 'bad'), false);
});

test('官方源失败时回退镜像源，并在一小时内复用成功结果', async () => {
  let total = 1000;
  const calls = [];
  const service = createVersionService({
    currentVersion: '1.0.0',
    now: () => total,
    urls: ['https://official.invalid/latest', 'https://mirror.invalid/latest'],
    fetch: async (url, init) => {
      calls.push([url, init]);
      if (url.includes('official')) throw new Error('offline');
      return registryResponse('1.0.1');
    },
  });
  const first = await service.check();
  assert.deepEqual(first, {
    current: '1.0.0', latest: '1.0.1', updateAvailable: true, ready: true, failed: false, checkedAt: 1000,
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1][1].headers.accept, 'application/json');
  assert.ok(calls[1][1].signal instanceof AbortSignal);

  total = 1000 + 59 * 60 * 1000;
  assert.deepEqual(await service.check(), first);
  assert.equal(calls.length, 2, '缓存期内不应再次访问网络');

  total += 2 * 60 * 1000;
  await service.check();
  assert.equal(calls.length, 4, '超过一小时 TTL 后应重新检查');
});

test('两个源都失败时标记 failed 并短暂退避，恢复后清除失败状态', async () => {
  let total = 2000;
  let calls = 0;
  let healthy = false;
  const service = createVersionService({
    currentVersion: '1.0.0',
    now: () => total,
    retryMs: 500,
    urls: ['https://a.invalid/latest', 'https://b.invalid/latest'],
    fetch: async () => {
      calls += 1;
      if (!healthy) throw new Error('network down');
      return registryResponse('1.0.0');
    },
  });
  const failed = await service.check();
  assert.deepEqual(failed, {
    current: '1.0.0', latest: null, updateAvailable: null, ready: false, failed: true, checkedAt: 2000,
  });
  assert.equal(calls, 2);
  total = 2499;
  assert.deepEqual(await service.check(), failed);
  assert.equal(calls, 2, '失败退避期内不重复请求');
  total = 2500;
  healthy = true;
  const recovered = await service.check();
  assert.deepEqual(recovered, {
    current: '1.0.0', latest: '1.0.0', updateAvailable: false, ready: true, failed: false, checkedAt: 2500,
  });
  assert.equal(calls, 3, '恢复时只询问首个成功源');
});

test('refresh 选项可绕过成功和失败缓存立即复查', async () => {
  let currentLatest = '1.0.1';
  let calls = 0;
  let total = 5000;
  const service = createVersionService({
    currentVersion: '1.0.0',
    now: () => total,
    urls: ['https://official.invalid/latest'],
    fetch: async () => {
      calls += 1;
      return registryResponse(currentLatest);
    },
  });
  assert.equal((await service.check()).latest, '1.0.1');
  currentLatest = '1.0.2';
  total += 10;
  assert.equal((await service.check()).latest, '1.0.1', '普通读取仍命中缓存');
  const forced = await service.check({ refresh: true });
  assert.equal(forced.latest, '1.0.2');
  assert.equal(forced.updateAvailable, true);
  assert.equal(forced.checkedAt, total);
  assert.equal(calls, 2);
  assert.equal((await service.check()).latest, '1.0.2', '强制刷新会更新随后的一小时缓存');
});

test('无效或非 2xx 响应不会产生误报更新', async () => {
  const service = createVersionService({
    currentVersion: '1.0.0',
    urls: ['https://official.invalid/latest', 'https://mirror.invalid/latest'],
    fetch: async (url) => (url.includes('official')
      ? registryResponse('9.9.9', false)
      : { ok: true, async json() { return { version: 'not-semver' }; } }),
  });
  const result = await service.check();
  assert.equal(result.ready, false);
  assert.equal(result.failed, true);
  assert.equal(result.updateAvailable, null);
});

test('并发检查共享一次请求，dispose 后不再发起网络访问', async () => {
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const service = createVersionService({
    currentVersion: '1.0.0',
    urls: ['https://official.invalid/latest'],
    fetch: async () => {
      calls += 1;
      await gate;
      return registryResponse('1.0.1');
    },
  });
  const first = service.check();
  const second = service.check();
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(calls, 1);
  assert.deepEqual(a, b);
  assert.equal(a.updateAvailable, true);
  service.dispose();
  await service.check();
  assert.equal(calls, 1);
});

test('POST 版本路由返回不缓存的 JSON 信封，并能处理内部错误', async () => {
  const routes = [];
  let effectDisposer;
  const connection = { fetch: { register(route) { routes.push(route); return () => { effectDisposer = 'disposed'; }; } } };
  const ctx = {
    inject(deps, callback) {
      assert.deepEqual(deps, ['connection']);
      callback({
        get(name) { assert.equal(name, 'connection'); return connection; },
        effect(mount) { effectDisposer = mount(); },
      });
    },
  };
  const service = createVersionService({
    currentVersion: '1.0.0',
    urls: ['https://official.invalid/latest'],
    fetch: async () => registryResponse('1.0.1'),
  });
  registerVersionRoute(ctx, service);
  assert.equal(routes.length, 1);
  assert.equal(routes[0].path, VERSION_ROUTE);
  assert.equal(VERSION_ROUTE, '/api/dsh-plugin-zhouyi/version-check');
  assert.deepEqual(routes[0].methods, ['POST']);
  assert.equal(routes[0].requestBody, 'buffered');
  const response = await routes[0].fetch(new Request('http://local/api/dsh-plugin-zhouyi/version-check', { method: 'POST', body: '{}' }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.value.latest, '1.0.1');
  assert.equal(body.value.updateAvailable, true);
  assert.equal(typeof effectDisposer, 'function');
  effectDisposer();
  assert.equal(effectDisposer, 'disposed');

  let failedRoutes;
  const failingCtx = {
    inject(_deps, callback) {
      callback({
        get() { return { fetch: { register(route) { failedRoutes = route; return () => {}; } } }; },
        effect(mount) { mount(); },
      });
    },
  };
  registerVersionRoute(failingCtx, { async check() { throw new Error('registry exploded'); } });
  const failed = await (await failedRoutes.fetch(new Request('http://local/x', { method: 'POST' }))).json();
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, 'dsh-plugin-zhouyi/version-check-failed');
  assert.match(failed.error.message, /registry exploded/);
});

test('版本路由把请求体 refresh=true 传给版本服务', async () => {
  let route;
  let received;
  const ctx = {
    inject(_deps, callback) {
      callback({
        get() { return { fetch: { register(value) { route = value; return () => {}; } } }; },
        effect(mount) { mount(); },
      });
    },
  };
  registerVersionRoute(ctx, {
    async check(options) {
      received = options;
      return { current: '1.0.0', latest: '1.0.1', updateAvailable: true, ready: true, failed: false, checkedAt: 1 };
    },
  });
  const response = await route.fetch(new Request('http://local/api/dsh-plugin-zhouyi/version-check', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"refresh":true}',
  }));
  assert.equal((await response.json()).ok, true);
  assert.deepEqual(received, { refresh: true });
  const cached = await route.fetch(new Request('http://local/api/dsh-plugin-zhouyi/version-check', { method: 'POST', body: '{}' }));
  assert.equal((await cached.json()).ok, true);
  assert.deepEqual(received, { refresh: false });
});

test('热更新后旧模块持有的路由委托给最近一次 apply 的版本服务', async () => {
  let oldRoute;
  let disposed = 0;
  const ctx1 = {
    inject(_deps, callback) {
      callback({
        get() { return { fetch: { register(route) { oldRoute = route; return () => {}; } } }; },
        effect(mount) { mount(); },
      });
    },
  };
  registerVersionRoute(ctx1, {
    async check() { return { latest: '1.0.5' }; },
    dispose() { disposed += 1; },
  });
  const ctx2 = {
    inject(_deps, callback) {
      callback({
        get() { return { fetch: { register() { throw new Error('route already registered'); } } }; },
        effect(mount) { mount(); },
      });
    },
  };
  let seen;
  registerVersionRoute(ctx2, {
    async check(options) { seen = options; return { latest: '1.0.6' }; },
    dispose() {},
  });
  assert.equal(disposed, 1, '旧服务在新 apply 时释放');
  const response = await oldRoute.fetch(new Request('http://local/api/dsh-plugin-zhouyi/version-check', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"refresh":true}',
  }));
  const envelope = await response.json();
  assert.equal(envelope.ok, true);
  assert.equal(envelope.value.latest, '1.0.6');
  assert.deepEqual(seen, { refresh: true });
});

test('没有 connection 或注入能力时安静跳过版本路由', () => {
  assert.doesNotThrow(() => registerVersionRoute({}, { async check() { throw new Error('should not run'); } }));
  assert.doesNotThrow(() => registerVersionRoute({ inject(_deps, callback) { callback({ get() { return undefined; } }); } }, {}));
});
