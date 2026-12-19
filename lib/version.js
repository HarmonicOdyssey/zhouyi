import { readFileSync } from 'node:fs';

/** Host HTTP route consumed by the browser update pill. */
export const VERSION_ROUTE = '/api/dsh-plugin-zhouyi/version-check';

/**
 * DSH 热更新会原地重载插件模块。已注册的原生路由可能仍由旧模块的闭包持有，
 * 因此让所有一代的路由共享进程级 holder，始终委托给最近一次 apply 创建的服务。
 */
const VERSION_HOLDER = Symbol.for('dsh-plugin-zhouyi/version-holder');

function versionHolder() {
  let holder = globalThis[VERSION_HOLDER];
  if (holder === undefined) {
    holder = { service: null };
    Object.defineProperty(globalThis, VERSION_HOLDER, { value: holder, configurable: true });
  }
  return holder;
}

/** Public npm registry first, then the npmmirror fallback, mirroring DSH community plugins. */
export const VERSION_URLS = Object.freeze([
  'https://registry.npmjs.org/dsh-plugin-zhouyi/latest',
  'https://registry.npmmirror.com/dsh-plugin-zhouyi/latest',
]);

export const VERSION_CACHE_TTL_MS = 60 * 60 * 1000;
export const VERSION_RETRY_MS = 30 * 1000;
export const VERSION_FETCH_TIMEOUT_MS = 8 * 1000;

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/** 读取当前安装副本的版本号。 */
export function loadCurrentVersion(url = new URL('../package.json', import.meta.url)) {
  const pkg = JSON.parse(readFileSync(url, 'utf8'));
  if (typeof pkg.version !== 'string' || pkg.version.trim() === '') {
    throw new Error('dsh-plugin-zhouyi: package.json 缺少版本号');
  }
  return pkg.version.trim();
}

function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const match = SEMVER.exec(value.trim());
  if (match === null) return null;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] === undefined ? [] : match[4].split('.'),
  };
}

/**
 * 按 SemVer 2.0 的优先级比较版本；无法解析时返回 null。
 * @returns {-1 | 0 | 1 | null}
 */
export function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (a === null || b === null) return null;
  for (let index = 0; index < 3; index += 1) {
    if (a.core[index] !== b.core[index]) return a.core[index] < b.core[index] ? -1 : 1;
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const x = a.prerelease[index];
    const y = b.prerelease[index];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xNumeric = /^\d+$/.test(x);
    const yNumeric = /^\d+$/.test(y);
    if (xNumeric && yNumeric) return Number(x) < Number(y) ? -1 : 1;
    if (xNumeric !== yNumeric) return xNumeric ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

/** 最新版本是否严格新于当前版本；任一方不是有效 SemVer 时返回 false。 */
export function isNewerVersion(latest, current) {
  const compared = compareVersions(latest, current);
  return compared !== null && compared > 0;
}

function versionFromRegistryBody(body) {
  if (body === null || typeof body !== 'object') return null;
  const version = body.version;
  return typeof version === 'string' && parseVersion(version) !== null ? version.trim() : null;
}

/**
 * 创建 npm 最新版本检查服务。成功结果缓存一小时，失败后三十秒内不重复请求；
 * 每次都先问 npm 官方源，失败时回退 npmmirror，全程不发送任何用户数据。
 */
export function createVersionService(options = {}) {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new TypeError('版本检查需要可用的 fetch');
  const now = options.now ?? (() => Date.now());
  const urls = options.urls ?? VERSION_URLS;
  const current = options.currentVersion ?? loadCurrentVersion();
  const ttlMs = options.ttlMs ?? VERSION_CACHE_TTL_MS;
  const retryMs = options.retryMs ?? VERSION_RETRY_MS;
  const timeoutMs = options.timeoutMs ?? VERSION_FETCH_TIMEOUT_MS;

  let latest = null;
  let checkedAt = 0;
  let failed = false;
  let inflight = null;
  let disposed = false;

  function snapshot() {
    return {
      current,
      latest,
      updateAvailable: latest === null ? null : isNewerVersion(latest, current),
      ready: latest !== null,
      failed,
      checkedAt,
    };
  }

  async function readOne(url) {
    const response = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response?.ok) return null;
    return versionFromRegistryBody(await response.json());
  }

  async function refresh() {
    let found = null;
    for (const url of urls) {
      if (disposed) break;
      try {
        found = await readOne(url);
      } catch {
        found = null;
      }
      if (found !== null) break;
    }
    latest = found;
    checkedAt = now();
    failed = found === null;
    return snapshot();
  }

  async function check(options = {}) {
    if (disposed) return snapshot();
    const force = options !== null && typeof options === 'object' && options.refresh === true;
    if (!force && checkedAt !== 0) {
      const age = now() - checkedAt;
      if (age < (failed ? retryMs : ttlMs)) return snapshot();
    }
    if (inflight !== null) return inflight;
    const task = refresh().finally(() => {
      if (inflight === task) inflight = null;
    });
    inflight = task;
    return task;
  }

  return {
    currentVersion: current,
    check,
    snapshot,
    dispose() {
      disposed = true;
    },
  };
}

function jsonResponse(value, status = 200) {
  return Response.json(value, { status, headers: { 'cache-control': 'no-store' } });
}

/**
 * 通过 DSH 的 connection.fetch 注册仅供已认证页面调用的 POST 版本路由。
 * 没有 connection 服务的环境（如纯 CLI）会安静跳过，不影响摇卦与解读。
 */
export function registerVersionRoute(ctx, service) {
  if (ctx === null || typeof ctx !== 'object' || typeof ctx.inject !== 'function') return;
  const holder = versionHolder();
  if (holder.service !== null && holder.service !== service && typeof holder.service.dispose === 'function') {
    holder.service.dispose();
  }
  holder.service = service;
  ctx.inject(['connection'], (c) => {
    const connection = typeof c.get === 'function' ? c.get('connection') : undefined;
    const register = connection?.fetch?.register;
    if (typeof register !== 'function') return;
    const mount = () => register({
      path: VERSION_ROUTE,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        let refresh = false;
        try {
          const body = await request.json();
          refresh = body !== null && typeof body === 'object' && body.refresh === true;
        } catch {
          // 空请求体或非 JSON 请求体按普通缓存读取处理。
        }
        try {
          const active = holder.service ?? service;
          return jsonResponse({ ok: true, value: await active.check({ refresh }) });
        } catch (error) {
          return jsonResponse({
            ok: false,
            error: { code: 'dsh-plugin-zhouyi/version-check-failed', message: error instanceof Error ? error.message : String(error) },
          });
        }
      },
    });
    try {
      if (typeof c.effect === 'function') c.effect(mount, 'dsh-plugin-zhouyi: version route');
      else mount();
    } catch {
      // 版本提示是增强能力；路由冲突或无权限时不能阻止摇卦插件本体加载。
    }
  });
}
