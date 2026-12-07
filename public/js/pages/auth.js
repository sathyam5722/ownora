import { api, session } from '../lib/api.js';
import { html, raw, $, onSubmit, field, toast, esc, dateFmt } from '../lib/ui.js';
import { go, setSession, state } from '../app.js';

const wrap = (title, sub, body, foot) => html`<section class="sec"><div class="container" style="max-width:460px"><div class="card"><h1 style="font-size:1.8rem">${title}</h1><p class="muted">${sub}</p>${body}</div><p class="center muted small mt">${foot}</p></div></section>`;
const next = (q) => (q.next && q.next.startsWith('/') && !q.next.startsWith('//') ? q.next : '/dashboard');

export async function login({ query }) {
  if (state.user) { go(next(query)); return { html: '' }; }
  return { title: 'Sign in', html: wrap('Welcome back', 'Sign in to your OWNORA account.', html`<form class="form" id="f"><div data-error></div>${field('Email', raw('<input type="email" name="email" required autocomplete="email">'))}${field('Password', raw('<input type="password" name="password" required autocomplete="current-password">'))}<button class="btn lg" type="submit">Sign in</button><a class="small" href="#/forgot" style="text-decoration:underline">Forgot password?</a></form>`, html`New here? <a href="#/register" style="text-decoration:underline">Create an account</a>`),
    mount(root) { onSubmit($('#f', root), async (d) => { await setSession(await api('/auth/login', { method: 'POST', body: d })); toast('Signed in'); go(next(query)); }); } };
}
export async function register({ query }) {
  if (state.user) { go('/dashboard'); return { html: '' }; }
  return { title: 'Create account', html: wrap('Create your account', 'Free forever for the basics. No card needed.', html`<form class="form" id="f"><div data-error></div>
    <div class="opt" role="radiogroup" aria-label="Account type"><label><input type="radio" name="accountType" value="user" checked><span>👤 Personal</span></label><label><input type="radio" name="accountType" value="business"><span>🏢 Business / retailer</span></label></div>
    ${field('Full name', raw('<input name="name" required autocomplete="name" minlength="2">'))}<div id="org" hidden>${field('Business name', raw('<input name="orgName">'))}</div>${field('Email', raw('<input type="email" name="email" required autocomplete="email">'))}
    <div class="two">${field('Phone (optional)', raw('<input name="phone" inputmode="tel" autocomplete="tel">'))}${field('City (optional)', raw('<input name="city" autocomplete="address-level2">'))}</div>
    ${field('Password', raw('<input type="password" name="password" required minlength="8" autocomplete="new-password">'), 'At least 8 characters with letters and numbers')}
    <label style="display:flex;gap:10px;font-size:.88rem"><input type="checkbox" name="agree" required> <span>I agree to the <a href="#/terms" style="text-decoration:underline">Terms</a> and <a href="#/privacy" style="text-decoration:underline">Privacy Policy</a>.</span></label>
    <button class="btn lg" type="submit">Create account</button></form>`, html`Already have an account? <a href="#/login" style="text-decoration:underline">Sign in</a>`),
    mount(root) { root.querySelectorAll('[name=accountType]').forEach((r) => r.addEventListener('change', () => { $('#org', root).hidden = $('[name=accountType]:checked', root).value !== 'business'; }));
      onSubmit($('#f', root), async (d) => { delete d.agree; await setSession(await api('/auth/register', { method: 'POST', body: d })); toast('Welcome to OWNORA!'); go(d.accountType === 'business' ? '/business' : next(query)); }); } };
}
export async function forgot() {
  return { title: 'Reset password', html: wrap('Reset your password', "Enter your email and we'll send a reset link.", html`<form class="form" id="f"><div data-error></div>${field('Email', raw('<input type="email" name="email" required>'))}<button class="btn lg">Send reset link</button><div id="out"></div></form>`, html`<a href="#/login" style="text-decoration:underline">Back to sign in</a>`),
    mount(root) { onSubmit($('#f', root), async (d) => { const r = await api('/auth/forgot-password', { method: 'POST', body: d }); $('#out', root).innerHTML = `<div class="alert ok mt">${esc(r.message)}</div>` + (r.devToken ? `<div class="alert warn mt small">Development mode: <a style="text-decoration:underline" href="#/reset?token=${esc(r.devToken)}">open reset link</a></div>` : ''); }); } };
}
export async function reset({ query }) {
  return { title: 'Choose a new password', html: wrap('Choose a new password', 'Pick a strong password you do not use elsewhere.', html`<form class="form" id="f"><div data-error></div>${field('New password', raw('<input type="password" name="password" required minlength="8" autocomplete="new-password">'))}<button class="btn lg">Update password</button></form>`, ''),
    mount(root) { onSubmit($('#f', root), async (d) => { await api('/auth/reset-password', { method: 'POST', body: { token: query.token, password: d.password } }); toast('Password updated. Please sign in.'); go('/login'); }); } };
}
export async function transferInvite({ params }) {
  let t; try { t = await api(`/transfers/preview/${params.token}`); } catch (e) { return { html: html`<div class="container sec" style="max-width:560px"><div class="empty"><div class="big">⌛</div><h2>Invitation unavailable</h2><p>${e.message}</p><a class="btn" href="#/">Home</a></div></div>` }; }
  return { title: 'Product handover', html: html`<section class="sec"><div class="container" style="max-width:560px"><div class="card"><span class="eyebrow">Product handover</span><h1 style="font-size:1.7rem">${t.from} wants to hand over a product</h1>
    <div class="passport mt"><b>${t.product.brand} ${t.product.name}</b><div class="muted small">${t.product.model || ''}</div>${t.product.warranty?.endDate ? html`<div class="row"><span class="muted">Warranty ends</span><b>${dateFmt(t.product.warranty.endDate)}</b></div>` : ''}<div class="row"><span class="muted">Shared with you</span><b>${[t.scope.warranty && 'warranty', t.scope.serviceHistory && 'service history', t.scope.invoice && 'invoice'].filter(Boolean).join(', ') || 'basic details'}</b></div><div class="row"><span class="muted">Expires</span><b>${dateFmt(t.expiresAt)}</b></div></div>
    ${t.message ? html`<p class="mt"><i>“${t.message}”</i></p>` : ''}<p class="muted small">Accepting makes you the registered custodian. It is a record transfer, not a legal title guarantee. Invite sent to <b>${t.toEmail}</b>.</p>
    ${state.user ? html`<div class="flex"><button class="btn" id="acc">Accept handover</button><a class="btn ghost" href="#/dashboard/transfers">Not now</a></div>` : html`<a class="btn" href="#/login?next=${encodeURIComponent('/transfer/' + params.token)}">Sign in to accept</a> <a class="btn sec" href="#/register?next=${encodeURIComponent('/transfer/' + params.token)}">Create account</a>`}</div></div></section>`,
  mount(root) { $('#acc', root)?.addEventListener('click', async (e) => { e.target.disabled = true; try { const r = await api('/transfers/accept-token', { method: 'POST', body: { token: params.token } }); toast('Product added to your account'); go('/dashboard/products/' + r.productId); } catch (err) { toast(err.message, 'bad'); e.target.disabled = false; } }); } };
}
