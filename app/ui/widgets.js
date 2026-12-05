// Latent: shared widgets. Sliders with Lightroom-style handling, panels with solo mode, segmented buttons, dialogs, menus.
import {html, useRef, useState, useEffect, signal} from './h.js';
import {Icon} from './icons.js';
import {prefs, setUi, ctxMenu, dialog} from './store.js';
import {t} from './i18n.js';

let hovered = null;
export const rightTab = signal('edit');

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const sgn = v => {const r = Math.round(v); return r > 0 ? '+' + r : r < 0 ? '−' + (-r) : '0';};
export const fmtExposure = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2);

function decimals(step) {return step >= 1 ? 0 : Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));}

export function Slider({label, value, min, max, step = 1, def = 0, onInput, onCommit, grad, fmt, map, disabled, tip, unit = '', fine = 1}) {
  const ref = useRef(null);
  const st = useRef({drag: false, wheelT: null});
  const [edit, setEdit] = useState(null);
  const bipolar = min < 0 && max > 0;
  const fwd = map === 'mired' ? v => (1e6 / min - 1e6 / v) / (1e6 / min - 1e6 / max) : v => (v - min) / (max - min);
  const inv = map === 'mired' ? p => 1e6 / (1e6 / min - p * (1e6 / min - 1e6 / max)) : p => min + p * (max - min);
  const q = v => {const d = decimals(step); const r = Math.round(clamp(v, min, max) / step) * step; return +r.toFixed(d);};
  const show = fmt ? fmt(value) : bipolar ? (step < 1 ? (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value).toFixed(decimals(step)) : sgn(value)) : (step < 1 ? (+value).toFixed(decimals(step)) : Math.round(value)) + unit;
  const p = clamp(fwd(value), 0, 1);
  const p0 = bipolar ? clamp(fwd(0), 0, 1) : 0;
  const changed = Math.abs(value - def) > step / 2;

  const setFromX = (x, e) => {
    const r = ref.current.getBoundingClientRect();
    if (e.altKey && st.current.drag) {
      const dx = (x - st.current.lastX) / r.width / 10 * fine;
      st.current.lastX = x;
      const np = clamp(fwd(st.current.v) + dx, 0, 1);
      const v = q(inv(np));
      st.current.v = inv(np);
      if (v !== st.current.out) {st.current.out = v; onInput?.(v);}
      return;
    }
    st.current.lastX = x;
    const np = clamp((x - r.left) / r.width, 0, 1);
    const v = q(inv(np));
    st.current.v = inv(np);
    if (v !== st.current.out) {st.current.out = v; onInput?.(v);}
  };
  const down = e => {
    if (disabled || e.button !== 0) return;
    if (e.detail === 2) {reset(); return;}
    e.preventDefault();
    st.current.drag = true; st.current.start = value; st.current.out = value; st.current.v = value; st.current.lastX = e.clientX;
    ref.current.setPointerCapture(e.pointerId);
    if (!e.altKey) setFromX(e.clientX, e);
  };
  const move = e => {if (st.current.drag) setFromX(e.clientX, e);};
  const up = e => {
    if (!st.current.drag) return;
    st.current.drag = false;
    try {ref.current.releasePointerCapture(e.pointerId);} catch {}
    if (st.current.out !== st.current.start) onCommit?.(st.current.out, label);
  };
  const reset = () => {if (value !== def) {onInput?.(def); onCommit?.(def, label);}};
  const nudge = (dir, big) => {
    const v = q(value + dir * step * (big ? 10 : 1) * (step < 1 && !big ? 1 : 1));
    if (v === value) return;
    onInput?.(v);
    clearTimeout(st.current.wheelT);
    st.current.wheelT = setTimeout(() => onCommit?.(v, label), 450);
  };
  const wheel = e => {
    if (disabled || !e.target.closest('.track')) return;
    e.preventDefault();
    st.current.acc = (st.current.acc || 0) + (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? -e.deltaY : e.deltaX);
    const n = Math.trunc(st.current.acc / 12);
    if (n) {st.current.acc -= n * 12; nudge(Math.sign(n), e.shiftKey);}
  };
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    el.addEventListener('wheel', wheel, {passive: false});
    return () => el.removeEventListener('wheel', wheel);
  });
  const api = {nudge};
  const commitEdit = () => {
    const raw = String(edit).replace(',', '.').replace('−', '-').replace(/[^\d.+-]/g, '');
    const v = q(parseFloat(raw));
    setEdit(null);
    if (Number.isFinite(v) && v !== value) {onInput?.(v); onCommit?.(v, label);}
  };
  const thumbStyle = `left:${p * 100}%`;
  const fillStyle = `left:${Math.min(p, p0) * 100}%;width:${Math.abs(p - p0) * 100}%`;
  return html`<div class=${'sl' + (changed ? ' changed' : '') + (grad ? ' grad' : '') + (disabled ? ' dis' : '')} style=${grad ? `--g:${grad}` : ''}
      onMouseEnter=${() => {hovered = api;}} onMouseLeave=${() => {if (hovered === api) hovered = null;}} data-tip=${tip || null}>
    <label onDblClick=${reset}>${label}</label>
    <div class="track" ref=${ref} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up}>
      <div class="ln"></div><div class="fill" style=${fillStyle}></div><div class="thumb" style=${thumbStyle}></div>
    </div>
    <output onClick=${() => !disabled && setEdit(String(value))}>${edit != null
      ? html`<input value=${edit} ref=${el => el && !el.dataset.f && (el.dataset.f = 1, el.focus(), el.select())} onInput=${e => setEdit(e.target.value)}
          onKeyDown=${e => {e.stopPropagation(); if (e.key === 'Enter') commitEdit(); else if (e.key === 'Escape') setEdit(null); else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {e.preventDefault(); const v = q((parseFloat(String(edit).replace('−', '-')) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)); setEdit(String(v)); onInput?.(v);}}}
          onBlur=${commitEdit}/>`
      : show}</output>
  </div>`;
}

export function sliderKey(e) {
  if (!hovered) return false;
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown' && e.key !== '+' && e.key !== '-' && e.key !== '=') return false;
  hovered.nudge(e.key === 'ArrowUp' || e.key === '+' || e.key === '=' ? 1 : -1, e.shiftKey);
  return true;
}

export function Panel({id, title, side = 'right', children, acts, toggle, onToggle, defOpen = true, tab, cls = ''}) {
  const ui = prefs.value.ui || {};
  const open = ui.panels?.[id] ?? defOpen;
  const solo = ui.solo?.[side];
  const [anim, setAnim] = useState(false);
  const click = e => {
    if (e.target.closest('.acts')) return;
    setAnim(true);
    setTimeout(() => setAnim(false), 260);
    if (e.altKey) {
      const s = {...(ui.solo || {}), [side]: !solo};
      setUi({solo: s});
      return;
    }
    const p = {...(ui.panels || {})};
    if (solo && !open) {
      for (const el of document.querySelectorAll(`.${side} .panel[data-id]`)) p[el.dataset.id] = false;
    }
    p[id] = !open;
    setUi({panels: p});
  };
  const tabHidden = tab && document.body.dataset.theme === 'C' && rightTab.value !== tab && side === 'right';
  return html`<div class=${`panel ${open ? 'open' : ''} ${anim ? 'anim' : ''} ${toggle === false ? 'disabled' : ''} ${tabHidden ? 'tabhide' : ''} ${cls}`} data-id=${id}>
    <div class="ph" onClick=${click}>
      <span class="tri"><${Icon} n="tri"/></span>
      <span class="nm">${title}</span>
      <span class="acts">${acts}${toggle != null ? html`<button class="ib" onClick=${() => onToggle?.(!toggle)} data-tip=${t('Show')}><i class=${'tog' + (toggle ? ' on' : '')}></i></button>` : null}</span>
    </div>
    <div class="pb"><div><div class="pin">${children}</div></div></div>
  </div>`;
}

export function Seg({options, value, onChange, cls = ''}) {
  return html`<div class=${'seg ' + cls}>${options.map(o => {
    const [v, l, tip] = Array.isArray(o) ? o : [o, o];
    return html`<button class=${v === value ? 'on' : ''} onClick=${() => onChange(v)} data-tip=${tip || null}>${l}</button>`;
  })}</div>`;
}

export function Check({label, checked, onChange, tip}) {
  return html`<label class="chk" data-tip=${tip || null}><input type="checkbox" checked=${!!checked} onChange=${e => onChange(e.target.checked)}/>${label}</label>`;
}

export function Select({value, options, onChange, style}) {
  return html`<select value=${value} onChange=${e => onChange(e.target.value)} style=${style}>
    ${options.map(o => {
      if (o && o.group) return html`<optgroup label=${o.group}>${o.options.map(x => html`<option value=${x[0]}>${x[1]}</option>`)}</optgroup>`;
      const [v, l] = Array.isArray(o) ? o : [o, o];
      return html`<option value=${v} selected=${String(v) === String(value)}>${l}</option>`;
    })}
  </select>`;
}

export function Stars({value, onSet, size}) {
  return html`<span class="stars">${[1, 2, 3, 4, 5].map(n => html`<i class=${n <= value ? 'on' : ''} onClick=${onSet ? e => {e.stopPropagation(); onSet(n === value ? 0 : n);} : null}><${Icon} n=${n <= value ? 'star' : 'starO'}/></i>`)}</span>`;
}

export function FlagIcon({flag, onClick}) {
  return html`<span class=${'flagi' + (flag === 1 ? ' on' : flag === -1 ? ' rej' : '')} onClick=${onClick}><${Icon} n=${flag === -1 ? 'reject' : flag === 1 ? 'flag' : 'flagO'}/></span>`;
}

export function Modal({title, children, buttons, onClose, cls = '', width}) {
  useEffect(() => {
    const k = e => {if (e.key === 'Escape') {e.stopPropagation(); onClose?.();}};
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  return html`<div class="overlay" onPointerDown=${e => {if (e.target === e.currentTarget) onClose?.();}}>
    <div class=${'dialog ' + cls} style=${width ? `width:${width}px` : ''}>
      ${title ? html`<h1>${title}</h1>` : null}
      <div class="body">${children}</div>
      ${buttons ? html`<div class="btns">${buttons}</div>` : null}
    </div>
  </div>`;
}

export function openMenu(e, items) {
  e.preventDefault();
  e.stopPropagation();
  ctxMenu.value = {x: e.clientX, y: e.clientY, items};
}

export function ContextMenu() {
  const m = ctxMenu.value;
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useEffect(() => {
    if (!m) return;
    const close = e => {if (!ref.current?.contains(e.target)) ctxMenu.value = null;};
    const key = e => {if (e.key === 'Escape') ctxMenu.value = null;};
    setTimeout(() => window.addEventListener('pointerdown', close), 0);
    window.addEventListener('keydown', key);
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos([Math.min(m.x, innerWidth - r.width - 6), Math.min(m.y, innerHeight - r.height - 6)]);
    return () => {window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', key); setPos(null);};
  }, [m]);
  if (!m) return null;
  return html`<div class="ctx" ref=${ref} style=${`left:${(pos || [m.x])[0]}px;top:${(pos || [0, m.y])[1]}px;${pos ? '' : 'visibility:hidden'}`}>
    ${m.items.filter(Boolean).map(it => it === '-' ? html`<hr/>` : html`<button disabled=${it.disabled} onClick=${() => {ctxMenu.value = null; it.action?.();}}>${it.label}${it.key ? html`<span>${it.key}</span>` : null}</button>`)}
  </div>`;
}

export function prompt({title, label, value = '', ok = t('OK'), extra}) {
  return new Promise(res => {
    dialog.value = {type: 'prompt', props: {title, label, value, ok, extra, res}};
  });
}

export function PromptDialog({title, label, value, ok, res, extra}) {
  const [v, setV] = useState(value);
  const done = r => {dialog.value = null; res(r);};
  return html`<${Modal} title=${title} onClose=${() => done(null)} width=${380} buttons=${html`
      <button class="btn" onClick=${() => done(null)}>${t('Cancel')}</button>
      <button class="btn primary" disabled=${!v.trim()} onClick=${() => done(v.trim())}>${ok}</button>`}>
    <div class="field"><span>${label}</span>
      <input type="text" value=${v} onInput=${e => setV(e.target.value)} ref=${el => el && !el.dataset.f && (el.dataset.f = 1, setTimeout(() => {el.focus(); el.select();}, 30))}
        onKeyDown=${e => {e.stopPropagation(); if (e.key === 'Enter' && v.trim()) done(v.trim()); if (e.key === 'Escape') done(null);}}/></div>
    ${extra}
  <//>`;
}
