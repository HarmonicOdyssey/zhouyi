import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');

function loadClient() {
  let definition;
  const sandbox = {
    window: { __ModuleLoader__: { load(value) { definition = value; } } },
    navigator: { languages: ['zh-CN', 'en-US'], language: 'zh-CN' },
    fetch: async () => ({ ok: false }),
    Date,
    Promise,
    console,
  };
  vm.runInNewContext(source, sandbox, { filename: 'dsh-plugin-zhouyi/client.js' });
  assert.ok(definition);
  return definition;
}

test('浏览器半侧以包名注册懒加载工厂并声明 slots 注入', () => {
  const definition = loadClient();
  assert.equal(definition.id, 'dsh-plugin-zhouyi');
  assert.equal(typeof definition.factory, 'function');
  const React = {
    createElement(type, props, ...children) { return { type, props, children }; },
    useState(initial) { return [initial, () => {}]; },
    useEffect() {},
  };
  const module = definition.factory((name) => {
    assert.equal(name, 'react');
    return React;
  });
  assert.deepEqual(Array.from(module.inject), ['slots']);
  assert.equal(typeof module.apply, 'function');
});

test('仅在发现新版本时渲染主题兼容的更新入口，点击打开插件详情页', () => {
  const definition = loadClient();
  const React = {
    createElement(type, props, ...children) { return { type, props, children }; },
    useState(initial) { return [initial, () => {}]; },
    useEffect() {},
  };
  const module = definition.factory(() => React);
  let registered;
  const opened = [];
  const ctx = {
    get(name) {
      if (name === 'pluginNavigation') return { openBundle(name) { opened.push(name); } };
      return undefined;
    },
    slots: {
      inject(name, callback) { assert.equal(name, 'conversation.input.dock'); callback(); },
      register(options, component) { registered = { options, component }; return () => {}; },
    },
  };
  module.apply(ctx);
  assert.equal(registered.options.name, 'conversation.input.dock');
  assert.equal(registered.options.id, 'zhouyi-update-pill');
  assert.equal(registered.options.order, -10);
  assert.equal(typeof registered.component, 'function');

  // useState(null)：没有可用更新时内层组件不渲染任何内容。
  const emptyWrapper = registered.component();
  assert.equal(emptyWrapper.type(emptyWrapper.props), null);

  // 模拟后端告知有 v9.9.9；组件应渲染一个带中文提示和主题变量的链接。
  React.useState = () => ['9.9.9', () => {}];
  const wrapper = registered.component();
  assert.equal(wrapper.type.name, 'ZhouyiUpdatePill');
  const anchor = wrapper.type(wrapper.props);
  assert.equal(anchor.type, 'a');
  assert.equal(anchor.children[0], '周易铜钱解卦 · 更新 ↑ v9.9.9');
  assert.match(anchor.props.title, /v9\.9\.9/);
  assert.match(anchor.props.style.border, /--dsw-alias-border-l2/);
  assert.match(anchor.props.style.background, /--dsw-alias-bg-layer-1/);
  assert.match(anchor.props.style.color, /--dsw-alias-label-primary/);
  assert.equal(anchor.props.style.alignSelf, 'center');
  assert.equal(anchor.props.href, 'https://github.com/HarmonicOdyssey/zhouyi/releases/latest');
  let prevented = false;
  anchor.props.onClick({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(opened, ['dsh-plugin-zhouyi']);
});

test('插件导航不可用时点击更新入口回退到 GitHub Releases', () => {
  const definition = loadClient();
  const React = {
    createElement(type, props, ...children) { return { type, props, children }; },
    useState(initial) { return [initial, () => {}]; },
    useEffect() {},
  };
  const module = definition.factory(() => React);
  let registered;
  module.apply({
    get() { return undefined; },
    slots: { inject(_name, cb) { cb(); }, register(options, component) { registered = { options, component }; return () => {}; } },
  });
  React.useState = () => ['2.0.0', () => {}];
  const wrapper = registered.component();
  const anchor = wrapper.type(wrapper.props);
  let prevented = false;
  anchor.props.onClick({ preventDefault() { prevented = true; } });
  assert.equal(prevented, false);
  assert.equal(anchor.props.target, '_blank');
});
