/* global window, navigator, fetch */
/**
 * Browser half: checks the npm-backed latest version through the local DSH route
 * and shows a compact update pill above the composer only when an update exists.
 * Clicking it opens this bundle's DSH plugin page, where DSH performs the update.
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-zhouyi',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const PACKAGE_NAME = 'dsh-plugin-zhouyi';
    const VERSION_ROUTE = 'api/dsh-plugin-zhouyi/version-check';
    const CACHE_TTL_MS = 60 * 60 * 1000;
    const RETRY_MS = 30 * 1000;
    const RELEASES_URL = 'https://github.com/HarmonicOdyssey/zhouyi/releases/latest';

    let cached = null;
    let inflight = null;

    async function readVersion() {
      if (cached !== null) {
        const ttl = cached.entry?.ready === true ? CACHE_TTL_MS : RETRY_MS;
        if (Date.now() - cached.at < ttl) return cached.entry;
      }
      if (inflight !== null) return inflight;
      inflight = fetch(VERSION_ROUTE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // 每次页面加载或客户端模块重新加载都请求 Host 立即复查 npm；
        // 同一页面内仍复用 cached 一小时的客户端结果。
        body: JSON.stringify({ refresh: true }),
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((body) => (body !== null && body.ok === true && body.value !== null && typeof body.value === 'object' ? body.value : null))
        .catch(() => null)
        .then((entry) => {
          cached = { at: Date.now(), entry };
          return entry;
        })
        .finally(() => {
          inflight = null;
        });
      return inflight;
    }

    function isChinese() {
      try {
        const language = (navigator.languages && navigator.languages[0]) || navigator.language || '';
        return String(language).toLowerCase().startsWith('zh');
      } catch {
        return false;
      }
    }

    function openPluginPage(ctx) {
      try {
        const navigation = ctx.get('pluginNavigation');
        if (navigation !== undefined && navigation !== null && typeof navigation.openBundle === 'function') {
          navigation.openBundle(PACKAGE_NAME);
          return true;
        }
      } catch {
        // Fall through to the GitHub release page when the Plugins page is unavailable.
      }
      return false;
    }

    function ZhouyiUpdatePill({ ctx }) {
      const state = React.useState(null);
      const latest = state[0];
      const setLatest = state[1];
      React.useEffect(() => {
        let active = true;
        void readVersion().then((entry) => {
          if (!active || entry === null) return;
          if (entry.updateAvailable === true && typeof entry.latest === 'string' && entry.latest !== '') {
            setLatest(entry.latest);
          }
        });
        return () => {
          active = false;
        };
      }, []);
      if (latest === null) return null;
      const zh = isChinese();
      const tip = zh
        ? `周易铜钱解卦有新版本 v${latest}，点击打开 DSH 插件页更新`
        : `A new Zhouyi coin divination version v${latest} is available. Open the DSH Plugins page to update.`;
      const label = zh ? `周易铜钱解卦 · 更新 ↑ v${latest}` : `Zhouyi coin divination · Update ↑ v${latest}`;
      return h('a', {
        href: RELEASES_URL,
        target: '_blank',
        rel: 'noreferrer',
        title: tip,
        'aria-label': tip,
        'data-zhouyi-update-pill': '',
        onClick(event) {
          if (openPluginPage(ctx)) event.preventDefault();
        },
        style: {
          display: 'flex',
          alignItems: 'center',
          width: 'max-content',
          maxWidth: '100%',
          boxSizing: 'border-box',
          alignSelf: 'center',
          margin: '0 auto',
          padding: '3px 10px',
          borderRadius: '999px',
          border: '1px solid var(--dsw-alias-border-l2)',
          background: 'var(--dsw-alias-bg-layer-1)',
          color: 'var(--dsw-alias-label-primary)',
          font: 'inherit',
          fontSize: '12px',
          lineHeight: '18px',
          textDecoration: 'none',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        },
      }, label);
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const UpdatePill = () => h(ZhouyiUpdatePill, { ctx });
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'zhouyi-update-pill',
          order: -10,
        }, UpdatePill));
      },
    };
  },
});
