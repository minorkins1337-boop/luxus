// Общий код сайта: API, токен, шапка, уведомления.
const TOKEN_KEY = 'luxurus_token';

const store = {
  get token() { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set token(v) { try { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); } catch {} },
};

async function api(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const h = { ...headers };
  if (store.token) h.Authorization = 'Bearer ' + store.token;
  let payload;
  if (raw) payload = raw;
  else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch('/api' + path, { method, headers: h, body: payload });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    if (res.status === 401) store.token = null;
    throw new Error(data.error || 'Ошибка ' + res.status);
  }
  return data;
}

function toast(text) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 2600);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtDate(ms) {
  if (!ms) return '—';
  return new Date(ms).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const LOGO_SVG = '<img src="/logo.png" alt="" class="logo-img" />';

function renderNav() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  const logged = Boolean(store.token);
  nav.innerHTML = `
    <a href="/" class="logo">${LOGO_SVG}Luxurus</a>
    <div class="nav-links">
      <a href="/#features">Функции</a>
      <a href="/#pricing">Цены</a>
      <a href="/#help">Помощь</a>
    </div>
    <div class="nav-actions">
      ${logged
        ? `<a class="btn btn-ghost btn-sm" href="/cabinet">Профиль</a><a class="btn btn-white btn-sm" href="/cabinet">Кабинет <span class="arr">→</span></a>`
        : `<a class="btn btn-ghost btn-sm" href="/login">Войти</a><a class="btn btn-white btn-sm" href="/login#register">Регистрация <span class="arr">→</span></a>`}
    </div>`;
  const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 10);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
}

function reveal() {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { threshold: 0.12 });
  document.querySelectorAll('.reveal').forEach((el) => io.observe(el));
}

document.addEventListener('DOMContentLoaded', () => {
  renderNav();
  reveal();
});
