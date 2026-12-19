'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

function decodeEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

class SimTextNode {
  constructor(text) {
    this.nodeType = 3;
    this.nodeValue = String(text ?? '');
    this.parentElement = null;
  }
  get textContent() { return this.nodeValue; }
  set textContent(v) { this.nodeValue = String(v ?? ''); }
}

class SimClassList {
  constructor(owner) {
    this._owner = owner;
    this._set = new Set();
  }
  _syncFromAttr(str) {
    this._set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean));
  }
  _syncToAttr() {
    this._owner._attrs.class = Array.from(this._set).join(' ');
  }
  add(...tokens) {
    tokens.filter(Boolean).forEach((t) => this._set.add(t));
    this._syncToAttr();
  }
  remove(...tokens) {
    tokens.forEach((t) => this._set.delete(t));
    this._syncToAttr();
  }
  contains(token) {
    return this._set.has(token);
  }
  toggle(token, force) {
    const shouldHave = force !== undefined ? Boolean(force) : !this._set.has(token);
    if (shouldHave) this._set.add(token);
    else this._set.delete(token);
    this._syncToAttr();
    return shouldHave;
  }
  toString() {
    return Array.from(this._set).join(' ');
  }
}

class SimElement {
  constructor(tagName, doc) {
    this.nodeType = 1;
    this.tagName = String(tagName || 'DIV').toUpperCase();
    this.ownerDocument = doc;
    this.parentElement = null;
    this.childNodes = [];
    this._attrs = Object.create(null);
    this._listeners = new Map();
    this.classList = new SimClassList(this);
    this.style = {};
    this._value = '';
    this._checked = false;
    this._disabled = false;
    this._hidden = false;
    this._open = false;
    this._selected = false;
    this._tabIndex = 0;
  }

  get id() { return this._attrs.id || ''; }
  [Symbol.for('nodejs.util.inspect.custom')]() {
    return `SimElement<${this.tagName}${this.id ? '#' + this.id : ''}>`;
  }
  set id(v) {
    if (this._attrs.id && this.ownerDocument._idMap.get(this._attrs.id) === this) {
      this.ownerDocument._idMap.delete(this._attrs.id);
    }
    this._attrs.id = String(v || '');
    if (this._attrs.id) this.ownerDocument._idMap.set(this._attrs.id, this);
  }

  get className() { return this.classList.toString(); }
  set className(v) {
    this._attrs.class = String(v || '');
    this.classList._syncFromAttr(this._attrs.class);
  }

  get children() {
    return this.childNodes.filter((n) => n.nodeType === 1);
  }
  get parentNode() { return this.parentElement; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }

  get hidden() { return this._hidden; }
  set hidden(v) {
    this._hidden = Boolean(v);
    if (this._hidden) this._attrs.hidden = '';
    else delete this._attrs.hidden;
  }

  get disabled() { return this._disabled; }
  set disabled(v) {
    this._disabled = Boolean(v);
    if (this._disabled) this._attrs.disabled = '';
    else delete this._attrs.disabled;
  }

  get checked() { return this._checked; }
  set checked(v) { this._checked = Boolean(v); }

  get open() { return this._open; }
  set open(v) {
    this._open = Boolean(v);
    if (this._open) this._attrs.open = '';
    else delete this._attrs.open;
  }

  get tabIndex() { return this._tabIndex; }
  set tabIndex(v) {
    this._tabIndex = Number(v) || 0;
    this._attrs.tabindex = String(this._tabIndex);
  }

  get placeholder() { return this._attrs.placeholder || ''; }
  set placeholder(v) { this._attrs.placeholder = String(v ?? ''); }

  get title() { return this._attrs.title || ''; }
  set title(v) { this._attrs.title = String(v ?? ''); }

  get type() { return this._attrs.type || (this.tagName === 'BUTTON' ? 'submit' : ''); }
  set type(v) { this._attrs.type = String(v ?? ''); }

  get min() { return this._attrs.min ?? ''; }
  set min(v) { this._attrs.min = String(v); }
  get max() { return this._attrs.max ?? ''; }
  set max(v) { this._attrs.max = String(v); }
  get step() { return this._attrs.step ?? ''; }
  set step(v) { this._attrs.step = String(v); }

  get width() { return Number(this._attrs.width) || 310; }
  set width(v) { this._attrs.width = String(v); }
  get height() { return Number(this._attrs.height) || 310; }
  set height(v) { this._attrs.height = String(v); }

  get options() {
    if (this.tagName !== 'SELECT') return [];
    return this.querySelectorAll('option');
  }

  get value() {
    if (this.tagName === 'SELECT') {
      const opts = this.options;
      const sel = opts.find((o) => o._selected);
      if (sel) return sel._attrs.value !== undefined ? sel._attrs.value : sel.textContent;
      if (this._value !== '') return this._value;
      if (opts[0]) return opts[0]._attrs.value !== undefined ? opts[0]._attrs.value : opts[0].textContent;
      return '';
    }
    if (this.tagName === 'OPTION') {
      return this._attrs.value !== undefined ? this._attrs.value : this.textContent;
    }
    return this._value;
  }
  set value(v) {
    const str = String(v ?? '');
    this._value = str;
    if (this.tagName === 'SELECT') {
      const opts = this.options;
      let matched = false;
      for (const o of opts) {
        const ov = o._attrs.value !== undefined ? o._attrs.value : o.textContent;
        if (!matched && ov === str) {
          o._selected = true;
          matched = true;
        } else {
          o._selected = false;
        }
      }
    }
  }

  get offsetParent() {
    let cur = this;
    while (cur) {
      if (cur._hidden || cur.classList.contains('hidden')) return null;
      if (cur.parentElement && cur.parentElement.tagName === 'DETAILS' && !cur.parentElement.open && cur.tagName !== 'SUMMARY') {
        return null;
      }
      cur = cur.parentElement;
    }
    return this.ownerDocument.body;
  }

  get textContent() {
    return this.childNodes.map((n) => n.textContent).join('');
  }
  set textContent(v) {
    for (const c of this.childNodes) c.parentElement = null;
    this.childNodes = [];
    const s = String(v ?? '');
    if (s.length > 0) {
      const tn = new SimTextNode(s);
      tn.parentElement = this;
      this.childNodes.push(tn);
    }
  }

  get innerHTML() {
    return this.childNodes.map((n) => (n.nodeType === 3 ? n.nodeValue : `<${n.tagName.toLowerCase()}>${n.innerHTML}</${n.tagName.toLowerCase()}>`)).join('');
  }
  set innerHTML(html) {
    for (const c of this.childNodes) c.parentElement = null;
    this.childNodes = [];
    if (!html) return;
    const frag = parseHtmlFragment(String(html), this.ownerDocument);
    for (const node of frag) this.appendChild(node);
  }

  setAttribute(name, val) {
    const k = String(name).toLowerCase();
    const s = String(val ?? '');
    if (k === 'id') { this.id = s; return; }
    if (k === 'class') { this.className = s; return; }
    this._attrs[k] = s;
    if (k === 'hidden') this._hidden = true;
    else if (k === 'disabled') this._disabled = true;
    else if (k === 'checked') this._checked = true;
    else if (k === 'open') this._open = true;
    else if (k === 'selected') this._selected = true;
    else if (k === 'value') this._value = s;
    else if (k === 'tabindex') this._tabIndex = Number(s) || 0;
  }

  getAttribute(name) {
    const k = String(name).toLowerCase();
    return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null;
  }

  hasAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this._attrs, String(name).toLowerCase());
  }

  removeAttribute(name) {
    const k = String(name).toLowerCase();
    delete this._attrs[k];
    if (k === 'hidden') this._hidden = false;
    if (k === 'disabled') this._disabled = false;
    if (k === 'open') this._open = false;
  }

  appendChild(node) {
    if (!node) return node;
    if (node.parentElement) node.parentElement.removeChild(node);
    node.parentElement = this;
    this.childNodes.push(node);
    if (node.nodeType === 1) this.ownerDocument._indexSubtree(node);
    return node;
  }

  prepend(node) {
    if (!node) return node;
    if (node.parentElement) node.parentElement.removeChild(node);
    node.parentElement = this;
    this.childNodes.unshift(node);
    if (node.nodeType === 1) this.ownerDocument._indexSubtree(node);
    return node;
  }

  removeChild(node) {
    const idx = this.childNodes.indexOf(node);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      node.parentElement = null;
    }
    return node;
  }

  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  addEventListener(type, fn) {
    if (typeof fn !== 'function') return;
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    const arr = this._listeners.get(type);
    if (!arr.includes(fn)) arr.push(fn);
  }

  removeEventListener(type, fn) {
    const arr = this._listeners.get(type);
    if (!arr) return;
    const idx = arr.indexOf(fn);
    if (idx >= 0) arr.splice(idx, 1);
  }

  dispatchEvent(ev) {
    if (!ev.target) ev.target = this;
    ev.currentTarget = this;
    if (typeof ev.preventDefault !== 'function') {
      ev.defaultPrevented = false;
      ev.preventDefault = () => { ev.defaultPrevented = true; };
    }
    if (typeof ev.stopPropagation !== 'function') {
      ev._stopped = false;
      ev.stopPropagation = () => { ev._stopped = true; };
    }
    const arr = (this._listeners.get(ev.type) || []).slice();
    for (const fn of arr) {
      fn.call(this, ev);
    }
    if (!ev._stopped && ev.bubbles !== false && this.parentElement) {
      this.parentElement.dispatchEvent(ev);
    } else if (!ev._stopped && ev.bubbles !== false && this === this.ownerDocument.body) {
      this.ownerDocument.dispatchEvent(ev);
    }
    return !ev.defaultPrevented;
  }

  click() {
    if (this._disabled) return;
    if (this.tagName === 'INPUT' && this.type === 'checkbox') {
      this._checked = !this._checked;
      this.dispatchEvent({ type: 'click', bubbles: true });
      this.dispatchEvent({ type: 'change', bubbles: true });
      return;
    }
    if (this.tagName === 'INPUT' && this.type === 'radio') {
      const wasChecked = this._checked;
      const groupName = this.getAttribute('name');
      if (groupName && this.ownerDocument && this.ownerDocument.body) {
        const allRadios = this.ownerDocument.body.querySelectorAll('input');
        for (const r of allRadios) {
          if (r !== this && r.type === 'radio' && r.getAttribute('name') === groupName) {
            r._checked = false;
          }
        }
      }
      this._checked = true;
      this.dispatchEvent({ type: 'click', bubbles: true });
      if (!wasChecked) this.dispatchEvent({ type: 'change', bubbles: true });
      return;
    }
    if (this.tagName === 'SUMMARY' && this.parentElement && this.parentElement.tagName === 'DETAILS') {
      this.parentElement.open = !this.parentElement.open;
    }
    this.dispatchEvent({ type: 'click', bubbles: true, clientX: 155, clientY: 155 });
  }

  focus() {
    if (!this._disabled) this.ownerDocument.activeElement = this;
  }

  blur() {
    this.ownerDocument._blurCount++;
    if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
  }

  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.width || 310, height: this.height || 310, right: 310, bottom: 310 };
  }

  getContext(kind) {
    if (kind !== '2d') return null;
    if (!this._ctx2d) {
      this._ctx2d = {
        calls: 0,
        strokeStyle: '',
        fillStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: '',
        globalAlpha: 1,
        clearRect() { this.calls++; },
        beginPath() { this.calls++; },
        arc() { this.calls++; },
        stroke() { this.calls++; },
        fill() { this.calls++; },
        moveTo() { this.calls++; },
        lineTo() { this.calls++; },
        closePath() { this.calls++; },
        save() { this.calls++; },
        restore() { this.calls++; },
        setLineDash() { this.calls++; },
        fillText() { this.calls++; },
        translate() { this.calls++; },
        rotate() { this.calls++; },
        strokeRect() { this.calls++; }
      };
    }
    return this._ctx2d;
  }

  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }

  matchesSelector(sel) {
    const s = sel.trim();
    if (!s) return false;
    if (s === 'button:not(:disabled)') return this.tagName === 'BUTTON' && !this._disabled;
    if (s === 'input:not(:disabled)') return this.tagName === 'INPUT' && !this._disabled;
    if (s === 'select:not(:disabled)') return this.tagName === 'SELECT' && !this._disabled;
    if (s === '[tabindex]:not([tabindex="-1"])') return this.hasAttribute('tabindex') && this.getAttribute('tabindex') !== '-1';
    if (s.startsWith('#')) return this.id === s.slice(1);
    if (s.startsWith('.')) return this.classList.contains(s.slice(1));
    if (s.startsWith('[role="') && s.endsWith('"]')) return this.getAttribute('role') === s.slice(7, -2);
    return this.tagName === s.toUpperCase();
  }

  querySelectorAll(selector) {
    const parts = String(selector).split(',').map((p) => p.trim()).filter(Boolean);
    const out = [];
    const visit = (node) => {
      for (const ch of node.children) {
        if (parts.some((p) => ch.matchesSelector(p))) out.push(ch);
        visit(ch);
      }
    };
    visit(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function parseAttributes(attrText, el) {
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(attrText)) !== null) {
    const name = m[1];
    const rawVal = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
    el.setAttribute(name, decodeEntities(rawVal));
  }
}

function parseHtmlFragment(html, doc) {
  const cleaned = html.replace(/<!--[\s\S]*?-->/g, '');
  const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g;
  const root = new SimElement('FRAGMENT', doc);
  const stack = [root];
  let lastIdx = 0;
  let m;
  while ((m = tagRe.exec(cleaned)) !== null) {
    if (m.index > lastIdx) {
      const txt = decodeEntities(cleaned.slice(lastIdx, m.index));
      if (txt) {
        const tn = new SimTextNode(txt);
        stack[stack.length - 1].appendChild(tn);
      }
    }
    const full = m[0];
    const tag = m[1].toLowerCase();
    const attrPart = m[2] || '';
    const isClosing = full.startsWith('</');
    const isSelfClosing = full.endsWith('/>') || VOID_TAGS.has(tag);

    if (isClosing) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName.toLowerCase() === tag) {
          stack.length = i;
          break;
        }
      }
    } else {
      const el = new SimElement(tag, doc);
      parseAttributes(attrPart.replace(/\/\s*$/, ''), el);
      stack[stack.length - 1].appendChild(el);
      if (!isSelfClosing) stack.push(el);
    }
    lastIdx = tagRe.lastIndex;
  }
  if (lastIdx < cleaned.length) {
    const tail = decodeEntities(cleaned.slice(lastIdx));
    if (tail) stack[stack.length - 1].appendChild(new SimTextNode(tail));
  }
  return root.childNodes.slice();
}

class SimDocument {
  constructor(bodyHtml) {
    this._idMap = new Map();
    this._listeners = new Map();
    this._blurCount = 0;
    this.documentElement = { lang: 'is' };
    this.title = '';
    this.hidden = false;
    this.visibilityState = 'visible';
    this.body = new SimElement('BODY', this);
    this.activeElement = this.body;
    const nodes = parseHtmlFragment(bodyHtml, this);
    for (const n of nodes) this.body.appendChild(n);
  }
  _indexSubtree(el) {
    if (el.id) this._idMap.set(el.id, el);
    for (const ch of el.children) this._indexSubtree(ch);
  }
  getElementById(id) {
    return this._idMap.get(String(id)) || null;
  }
  createElement(tag) {
    return new SimElement(tag, this);
  }
  createTextNode(text) {
    return new SimTextNode(text);
  }
  querySelectorAll(sel) {
    return this.body.querySelectorAll(sel);
  }
  querySelector(sel) {
    return this.body.querySelector(sel);
  }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const arr = this._listeners.get(type);
    if (!arr) return;
    const idx = arr.indexOf(fn);
    if (idx >= 0) arr.splice(idx, 1);
  }
  dispatchEvent(ev) {
    if (!ev.target) ev.target = this.activeElement || this.body;
    if (typeof ev.preventDefault !== 'function') {
      ev.defaultPrevented = false;
      ev.preventDefault = () => { ev.defaultPrevented = true; };
    }
    const arr = (this._listeners.get(ev.type) || []).slice();
    for (const fn of arr) fn.call(this, ev);
    return !ev.defaultPrevented;
  }
}

function visibleAccessibleSubtreeText(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.nodeValue;
  if (node.nodeType !== 1) return '';
  if (node.getAttribute('aria-hidden') === 'true' || node.hidden || node.classList.contains('hidden')) return '';
  return node.childNodes.map(visibleAccessibleSubtreeText).join('');
}

function computeAccessibleName(el, doc) {
  if (!el || el.nodeType !== 1) return '';
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const parts = labelledBy.split(/\s+/).map((id) => doc.getElementById(id)).filter(Boolean);
    const joined = parts.map(visibleAccessibleSubtreeText).join(' ').replace(/\s+/g, ' ').trim();
    if (joined) return joined;
  }
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();

  if (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') {
    if (el.id) {
      const labels = doc.querySelectorAll('label');
      const linked = labels.find((l) => l.getAttribute('for') === el.id);
      if (linked) {
        const txt = visibleAccessibleSubtreeText(linked).replace(/\s+/g, ' ').trim();
        if (txt) return txt;
      }
    }
    let cur = el.parentElement;
    while (cur) {
      if (cur.tagName === 'LABEL') {
        const cloneParts = cur.childNodes
          .filter((n) => n !== el)
          .map(visibleAccessibleSubtreeText)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (cloneParts) return cloneParts;
      }
      cur = cur.parentElement;
    }
  }
  return visibleAccessibleSubtreeText(el).replace(/\s+/g, ' ').trim();
}

// Mock Web Audio API with full parameter & node inspection
const MAX_MOCK_AUDIO_PARAM_EVENTS = 500;
class MockAudioParam {
  constructor(initial = 0) {
    this.value = initial;
    this.events = [];
  }
  _push(ev) {
    if (this.events.length >= MAX_MOCK_AUDIO_PARAM_EVENTS) this.events.shift();
    this.events.push(ev);
  }
  setValueAtTime(v, t) { this.value = v; this._push(['set', v, t]); }
  linearRampToValueAtTime(v, t) { this.value = v; this._push(['lin', v, t]); }
  exponentialRampToValueAtTime(v, t) { this.value = v; this._push(['exp', v, t]); }
  setTargetAtTime(v, t, tc) { this.value = v; this._push(['target', v, t, tc]); }
}

class MockAudioNode {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.outputs = [];
  }
  connect(dest) {
    this.outputs.push(dest);
    return dest;
  }
  disconnect() {
    this.outputs = [];
  }
}

class MockAudioContext {
  constructor(opts = {}) {
    this.sampleRate = 44100;
    this.currentTime = 0;
    this.state = opts.startSuspended ? 'suspended' : 'running';
    this.destination = new MockAudioNode(this, 'destination');
    this.activeBufferSources = [];
    this.startedSources = [];
    this.decodeCount = 0;
  }
  _setSimState(s) { this.state = s; }
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
  suspend() {
    this.state = 'suspended';
    return Promise.resolve();
  }
  createGain() {
    const n = new MockAudioNode(this, 'gain');
    n.gain = new MockAudioParam(1);
    return n;
  }
  createBiquadFilter() {
    const n = new MockAudioNode(this, 'biquad');
    n.type = 'lowpass';
    n.frequency = new MockAudioParam(18000);
    n.Q = new MockAudioParam(1);
    return n;
  }
  createDelay() {
    const n = new MockAudioNode(this, 'delay');
    n.delayTime = new MockAudioParam(0);
    return n;
  }
  createChannelMerger() {
    return new MockAudioNode(this, 'merger');
  }
  createConvolver() {
    const n = new MockAudioNode(this, 'convolver');
    n.buffer = null;
    return n;
  }
  createDynamicsCompressor() {
    const n = new MockAudioNode(this, 'compressor');
    n.threshold = new MockAudioParam(-24);
    n.knee = new MockAudioParam(30);
    n.ratio = new MockAudioParam(12);
    n.attack = new MockAudioParam(0.003);
    n.release = new MockAudioParam(0.25);
    return n;
  }
  createOscillator() {
    const n = new MockAudioNode(this, 'osc');
    n.type = 'sine';
    n.frequency = new MockAudioParam(440);
    n.start = () => { this.startedSources.push(n); };
    n.stop = () => {};
    return n;
  }
  createStereoPanner() {
    const n = new MockAudioNode(this, 'stereopanner');
    n.pan = new MockAudioParam(0);
    return n;
  }
  createBuffer(channels, length, sampleRate) {
    const chData = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: (c) => chData[c]
    };
  }
  createBufferSource() {
    const n = new MockAudioNode(this, 'bufferSource');
    n.buffer = null;
    n.playbackRate = new MockAudioParam(1);
    n.onended = null;
    n.started = false;
    n.stopped = false;
    n.start = () => {
      n.started = true;
      this.startedSources.push(n);
      this.activeBufferSources.push(n);
    };
    n.stop = () => {
      n.stopped = true;
      const idx = this.activeBufferSources.indexOf(n);
      if (idx >= 0) this.activeBufferSources.splice(idx, 1);
    };
    n.finishPlayback = () => {
      const idx = this.activeBufferSources.indexOf(n);
      if (idx >= 0) this.activeBufferSources.splice(idx, 1);
      if (typeof n.onended === 'function') n.onended();
    };
    return n;
  }
  async decodeAudioData(arrayBuf) {
    this.decodeCount++;
    const bytes = new Uint8Array(arrayBuf || 0);
    if (bytes.length < 4) throw new Error('Empty or truncated audio buffer');
    // Reject explicitly corrupted test payloads starting with 'BAD!'
    if (bytes[0] === 0x42 && bytes[1] === 0x41 && bytes[2] === 0x44 && bytes[3] === 0x21) {
      throw new Error('EncodingError: Unable to decode corrupt audio data');
    }
    const buf = this.createBuffer(1, 22050, 44100);
    const data = buf.getChannelData(0);
    for (let i = 0; i < 400; i++) data[i] = 0.2 * Math.sin(i * 0.1);
    return buf;
  }
}

class MockStorage {
  constructor(opts = {}) {
    this._map = new Map(Object.entries(opts.initial || {}));
    this.throwOnSet = Boolean(opts.throwOnSet);
  }
  getItem(k) { return this._map.has(k) ? this._map.get(k) : null; }
  setItem(k, v) {
    if (this.throwOnSet) {
      const err = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this._map.set(String(k), String(v));
  }
  removeItem(k) { this._map.delete(String(k)); }
  clear() { this._map.clear(); }
}

// Minimal valid synthetic MP3 frame bytes (MPEG-1 Layer III 44.1kHz) for fast tests
const SYNTH_MP3_B64 = Buffer.from([0xFF, 0xFB, 0x90, 0x64, 0x00, 0x00, 0x00, 0x00, 0x49, 0x6E, 0x66, 0x6F]).toString('base64');

const partsCache = new Map();
function getGameParts(customFile = null) {
  const htmlPath = customFile
    ? (path.isAbsolute(customFile) ? customFile : path.resolve(__dirname, '..', customFile))
    : path.resolve(__dirname, '..', 'index.html');
  const htmlDir = path.dirname(htmlPath);
  const htmlMtime = fs.statSync(htmlPath).mtimeMs;
  const cached = partsCache.get(htmlPath);
  if (cached && cached.htmlMtime === htmlMtime) {
    let allFresh = true;
    for (const dep of cached.deps) {
      if (!fs.existsSync(dep.file) || fs.statSync(dep.file).mtimeMs !== dep.mtimeMs) {
        allFresh = false;
        break;
      }
    }
    if (allFresh) return cached.result;
  }

  const rawSource = fs.readFileSync(htmlPath, 'utf8');
  const bodyWrapMatch = rawSource.match(/<body(?:\s[^>]*)?>([\s\S]*?)<\/body>/i);
  if (!bodyWrapMatch) throw new Error(`Could not extract <body> from ${customFile || 'index.html'}`);

  const commentOrScriptRe = /(<!--[\s\S]*?-->)|<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  const bodyHtml = bodyWrapMatch[1].replace(commentOrScriptRe, (m, comment) => (comment ? comment : ''));

  const scriptChunks = [];
  const deps = [];
  const srcAttrRe = /\bsrc\s*=\s*(["'])([^"']+)\1/i;
  const typeAttrRe = /\btype\s*=\s*(["'])([^"']+)\1/i;
  let m;
  commentOrScriptRe.lastIndex = 0;
  while ((m = commentOrScriptRe.exec(rawSource)) !== null) {
    if (m[1]) continue; // Skip HTML comments cleanly without corrupting JS strings
    const attrs = m[2] || '';
    const typeMatch = attrs.match(typeAttrRe);
    if (typeMatch) {
      const mime = typeMatch[2].trim().toLowerCase();
      if (mime && mime !== 'text/javascript' && mime !== 'application/javascript' && mime !== 'module') continue;
    }
    const srcMatch = attrs.match(srcAttrRe);
    if (srcMatch) {
      const rawSrc = srcMatch[2].trim();
      if (/^(?:https?:)?\/\//i.test(rawSrc)) continue;
      const relSrc = rawSrc.replace(/^\.\//, '');
      const depPath = path.resolve(htmlDir, relSrc);
      if (!fs.existsSync(depPath)) {
        throw new Error(`Referenced local script not found in ${customFile || 'index.html'}: ${rawSrc} (${depPath})`);
      }
      deps.push({ file: depPath, mtimeMs: fs.statSync(depPath).mtimeMs });
      scriptChunks.push(fs.readFileSync(depPath, 'utf8'));
    } else {
      scriptChunks.push(m[3] || '');
    }
  }
  if (!scriptChunks.length) throw new Error(`Could not extract any <script> from ${customFile || 'index.html'}`);
  const result = { bodyHtml, scriptCode: scriptChunks.join('\n;\n'), fullHtml: rawSource };
  partsCache.set(htmlPath, { htmlMtime, deps, result });
  return result;
}

function createGameEnv(options = {}) {
  const { bodyHtml, scriptCode } = getGameParts(options.htmlFile || null);
  const doc = new SimDocument(bodyHtml);
  const storage = new MockStorage({ initial: options.initialStorage, throwOnSet: options.storageQuotaError });
  const winListeners = new Map();
  const intervals = new Map();
  let nextIntervalId = 1;
  const createdAudioContexts = [];
  const createdHtmlAudios = [];
  const utterances = [];
  const mediaHandlers = new Map();

  const devSimEnabled = options.devSim !== undefined ? Boolean(options.devSim) : true;
  const searchStr = options.search !== undefined ? options.search : (devSimEnabled ? '?devsim=1' : '');

  const speechSynthesis = {
    speaking: false,
    voices: options.voices || [{ lang: 'en-US', name: 'Mock English' }, { lang: 'da-DK', name: 'Mock Danish' }],
    getVoices() { return this.voices; },
    speak(utt) {
      this.speaking = true;
      utterances.push(utt);
    },
    cancel() {
      this.speaking = false;
    },
    finishLatest() {
      this.speaking = false;
      const last = utterances[utterances.length - 1];
      if (last && typeof last.onend === 'function') last.onend();
    }
  };

  class MockHtmlAudio {
    constructor(src) {
      this.src = src;
      this.playsInline = false;
      this.volume = 1;
      this.paused = true;
      this.onended = null;
      this.onerror = null;
      createdHtmlAudios.push(this);
    }
    play() {
      if (options.failHtmlAudio) {
        if (typeof this.onerror === 'function') this.onerror(new Error('HTMLAudio blocked'));
        return Promise.reject(new Error('HTMLAudio blocked'));
      }
      this.paused = false;
      return Promise.resolve();
    }
    pause() { this.paused = true; }
  }

  class SpeechSynthesisUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.rate = 1;
      this.pitch = 1;
      this.onend = null;
      this.onerror = null;
    }
  }

  const navigatorObj = {
    userAgent: options.userAgent || 'Mozilla/5.0 (Linux; Android 14) Chrome/125.0',
    platform: options.platform || 'Linux armv8l',
    maxTouchPoints: options.maxTouchPoints !== undefined ? options.maxTouchPoints : 5,
    audioSession: { type: 'ambient' },
    vibrate: () => true,
    clipboard: { writeText: async (txt) => { navigatorObj._copied = txt; } },
    wakeLock: {
      request: async () => ({
        released: false,
        addEventListener() {},
        async release() { this.released = true; }
      })
    },
    mediaSession: {
      playbackState: 'none',
      metadata: null,
      setActionHandler(action, fn) {
        if (fn) mediaHandlers.set(action, fn);
        else mediaHandlers.delete(action);
      }
    },
    serviceWorker: {
      register: async () => ({}),
      getRegistration: async () => null
    }
  };

  if (options.hasGeolocation !== false) {
    navigatorObj.geolocation = {
      watchPosition(onPos, onErr) {
        navigatorObj._geoOnPos = onPos;
        navigatorObj._geoOnErr = onErr;
        return 101;
      },
      clearWatch() {
        navigatorObj._geoCleared = true;
      }
    };
  }

  const pendingTimeouts = new Set();
  const seededMath = (typeof options.seed === 'number' && Number.isFinite(options.seed))
    ? (() => {
        let a = options.seed >>> 0;
        const rng = () => {
          a = (a + 0x6D2B79F5) >>> 0;
          let t = Math.imul(a ^ (a >>> 15), 1 | a);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const m = Object.create(Math);
        m.random = rng;
        return m;
      })()
    : Math;

  const AudioCtxCtor = function () {
    const ctx = new MockAudioContext({ startSuspended: options.startAudioSuspended });
    createdAudioContexts.push(ctx);
    return ctx;
  };

  const windowObj = {
    __ENABLE_SOUNDSEEKERS_DEV__: devSimEnabled ? true : undefined,
    __ENABLE_MOTION_LAB_DEV__: devSimEnabled ? true : undefined,
    isSecureContext: options.isSecureContext !== undefined ? Boolean(options.isSecureContext) : true,
    document: doc,
    navigator: navigatorObj,
    localStorage: storage,
    location: {
      protocol: options.isSecureContext === false ? 'http:' : 'https:',
      pathname: '/' + (options.htmlFile || 'index.html'),
      search: searchStr,
      hash: options.hash || '',
      reload: () => { windowObj._reloaded = true; }
    },
    history: {
      replaceState: (_s, _t, url) => {
        if (typeof url === 'string' && !url.includes('#')) windowObj.location.hash = '';
      }
    },
    URLSearchParams,
    screen: { orientation: { angle: 0 } },
    orientation: 0,
    AudioContext: options.noWebAudio ? undefined : AudioCtxCtor,
    webkitAudioContext: undefined,
    Audio: MockHtmlAudio,
    Blob: class MockBlob {
      constructor(parts = [], opts = {}) {
        this.parts = parts;
        this.type = opts.type || '';
      }
    },
    ArrayBuffer,
    URL: {
      createObjectURL: () => 'blob:mock-audio-url',
      revokeObjectURL: () => {}
    },
    MediaMetadata: class MediaMetadata { constructor(init) { Object.assign(this, init); } },
    SpeechSynthesisUtterance,
    speechSynthesis,
    Event: class MockEvent { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } },
    DeviceOrientationEvent: options.iosPermissionPrompt ? {
      requestPermission: async () => options.iosOrientationPerm || 'granted'
    } : function DeviceOrientationEvent() {},
    DeviceMotionEvent: options.iosPermissionPrompt ? {
      requestPermission: async () => options.iosMotionPerm || 'granted'
    } : function DeviceMotionEvent() {},
    performance: { now: () => 1000 },
    requestAnimationFrame: (cb) => { cb(); return 1; },
    setTimeout: (fn, ms) => {
      const id = setTimeout(() => {
        pendingTimeouts.delete(id);
        fn();
      }, ms);
      pendingTimeouts.add(id);
      return id;
    },
    clearTimeout: (id) => {
      pendingTimeouts.delete(id);
      clearTimeout(id);
    },
    setInterval: (fn, ms) => {
      const id = nextIntervalId++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval: (id) => intervals.delete(id),
    atob: (b64) => Buffer.from(b64, 'base64').toString('binary'),
    btoa: (bin) => Buffer.from(bin, 'binary').toString('base64'),
    fetch: options.fetch || (async () => ({ ok: false, status: 503, json: async () => ({}) })),
    console,
    Math: seededMath,
    Date,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    Promise,
    RegExp,
    Error,
    TypeError,
    Uint8Array,
    Float32Array,
    AbortController,
    parseInt,
    parseFloat,
    isNaN,
    Infinity,
    NaN,
    encodeURIComponent,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const arr = (winListeners.get(ev.type) || []).slice();
      for (const fn of arr) fn(ev);
    }
  };
  windowObj.window = windowObj;
  windowObj.globalThis = windowObj;

  // Populate lightweight synthetic embedded clips when requested so SFX + TTS paths are exercised quickly
  let finalScript = scriptCode;
  if (options.withSyntheticAudio !== false) {
    const creatures = ['cricket', 'frog', 'chime', 'owl', 'puffin', 'fox', 'bee'];
    const sfx = {};
    const tts = {};
    for (const cid of creatures) {
      sfx[cid] = SYNTH_MP3_B64;
      for (const lang of ['is', 'en', 'da']) {
        for (const k of ['win', 'win2', 'wrong', 'wrong2', 'fact',
          'r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9',
          'm0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7',
          'h0', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8']) {
          tts[`${lang}|${cid}|${k}`] = SYNTH_MP3_B64;
        }
      }
    }
    for (const lang of ['is', 'en', 'da']) {
      for (const sk of ['near', 'hurry', 'levelup', 'riddles_unlocked', 'sound_match', 'cal_done', 'home_beacon', 'boundary', 'beckoned', 'escaped',
        'dist_very_close', 'dist_pretty_close', 'dist_far',
        'm_1', 'm_2', 'm_3', 'm_4', 'm_5', 'm_6', 'm_7', 'm_8', 'm_9', 'm_10', 'm_11', 'm_12', 'm_13', 'm_14', 'm_15', 'm_16', 'm_17', 'm_18', 'm_19', 'm_20',
        'm_25', 'm_30', 'm_35', 'm_40', 'm_45', 'm_50', 'm_60', 'm_70', 'm_80', 'm_90', 'm_100', 'm_over100',
        'num_1', 'num_2', 'num_3', 'dir_ahead', 'dir_behind', 'dir_left', 'dir_right', 'dir_slight_left', 'dir_slight_right',
        'clk_1', 'clk_2', 'clk_3', 'clk_4', 'clk_5', 'clk_6', 'clk_7', 'clk_8', 'clk_9', 'clk_10', 'clk_11', 'clk_12',
        ...creatures.map((c) => `name_${c}`)]) {
        tts[`${lang}|sys|${sk}`] = SYNTH_MP3_B64;
      }
      for (const rk of ['pip_disc_01', 'pip_disc_02', 'pip_greet_01', 'pip_greet_02', 'pip_greet_03', 'pip_escort_01', 'pip_home_01',
        'bubbles_disc_01', 'bubbles_disc_02', 'bubbles_greet_01', 'bubbles_greet_02', 'bubbles_escort_01', 'bubbles_home_01']) {
        tts[`${lang}|story|${rk}`] = SYNTH_MP3_B64;
      }
    }
    finalScript = scriptCode.replace(
      'const EMBEDDED_AUDIO = /*__EMBEDDED_AUDIO__*/ { sfx: {}, tts: {} };',
      `const EMBEDDED_AUDIO = ${JSON.stringify({ sfx, tts })};`
    );
  }

  if (options.mockNfc) {
    windowObj.NDEFReader = class MockNDEFReader {
      constructor() {
        this._listeners = {};
        windowObj._lastNdefReader = this;
      }
      async scan() { this.scanning = true; }
      addEventListener(type, fn) { this._listeners[type] = fn; }
      emitTag() { if (this._listeners.reading) this._listeners.reading({}); }
    };
  }

  vm.runInNewContext(finalScript, windowObj, { filename: options.htmlFile || 'index.html' });

  return {
    window: windowObj,
    document: doc,
    storage,
    navigator: navigatorObj,
    dev: windowObj.__SOUNDSEEKERS_DEV__ || windowObj.__MOTION_LAB_DEV__,
    audioContexts: createdAudioContexts,
    htmlAudios: createdHtmlAudios,
    utterances,
    speechSynthesis,
    mediaHandlers,
    computeAccessibleName: (el) => computeAccessibleName(el, doc),
    cleanup() {
      intervals.clear();
      for (const id of pendingTimeouts) clearTimeout(id);
      pendingTimeouts.clear();
    }
  };
}

module.exports = {
  createGameEnv,
  getGameParts,
  computeAccessibleName,
  SYNTH_MP3_B64
};
