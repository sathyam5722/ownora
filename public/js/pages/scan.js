import { api } from '../lib/api.js';
import { html, raw, $, $$, onSubmit, field, toast, dateFmt, title, esc } from '../lib/ui.js';
import { go } from '../app.js';

const extractId = (txt) => { const m = String(txt).match(/#\/p\/([A-Za-z0-9]{6,20})/) || String(txt).match(/^\s*([A-Za-z0-9]{6,20})\s*$/); return m ? m[1].toUpperCase() : null; };

export async function scan() {
  return { title: 'Scan a QR passport', html: html`<section class="sec tight"><div class="container" style="max-width:760px"><span class="eyebrow">▣ QR product passport</span><h1 style="font-size:2.2rem">Scan a product QR</h1><p class="muted">No app needed. A scan shows only what the owner chose to share — it never proves a product is genuine, new or not stolen.</p>
    <div class="card"><div class="scanbox" id="box" hidden><video id="vid" playsinline muted></video></div><div id="cam-msg" class="muted small center mt"></div>
    <div class="flex wrap mt" style="justify-content:center"><button class="btn" id="start">📷 Start camera</button><label class="btn sec" style="cursor:pointer">🖼 Upload QR photo<input type="file" id="img" accept="image/*" hidden></label></div></div>
    <form class="card form mt" id="mf"><h3>Enter the ID manually</h3><div data-error></div><div class="flex">${raw('<input name="id" placeholder="e.g. OWK4M8T2QXAB" required aria-label="Passport ID" style="text-transform:uppercase">')}<button class="btn" type="submit">Open</button></div><span class="muted small">The ID is printed under the QR code on your sticker or card.</span></form></div></section>`,
  mount(root) {
    const msg = $('#cam-msg', root); let stream, raf, done = false;
    const stop = () => { done = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
    const hit = (text) => { const id = extractId(text); if (id) { stop(); go('/p/' + id); } else toast('That QR is not an OWNORA passport', 'bad'); };
    window.addEventListener('hashchange', stop, { once: true });
    $('#start', root).onclick = async () => {
      if (!('BarcodeDetector' in window)) { msg.textContent = 'Live scanning is not supported in this browser. Upload a photo of the QR or enter the ID below.'; return; }
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); } catch { msg.textContent = 'Camera permission was denied. You can upload a photo or enter the ID manually.'; return; }
      const det = new BarcodeDetector({ formats: ['qr_code'] }); const v = $('#vid', root); v.srcObject = stream; await v.play(); $('#box', root).hidden = false; msg.textContent = 'Point the camera at the QR code…';
      const tick = async () => { if (done) return; try { const r = await det.detect(v); if (r[0]) return hit(r[0].rawValue); } catch { /* frame not ready */ } raf = requestAnimationFrame(tick); }; tick();
    };
    $('#img', root).addEventListener('change', async (e) => { const f = e.target.files[0]; if (!f) return; if (!('BarcodeDetector' in window)) { msg.textContent = 'Photo decoding is not supported in this browser — please enter the ID manually.'; return; }
      try { const bmp = await createImageBitmap(f); const r = await new BarcodeDetector({ formats: ['qr_code'] }).detect(bmp); r[0] ? hit(r[0].rawValue) : (msg.textContent = 'No QR code found in that photo. Try a clearer, closer shot.'); } catch { msg.textContent = 'Could not read that image.'; } });
    onSubmit($('#mf', root), async (d) => { const id = extractId(d.id); if (!id) throw new Error('Enter a valid passport ID (letters and numbers)'); go('/p/' + id); });
  } };
}

export async function passport({ params, state }) {
  let p; try { p = await api(`/public/passport/${params.id}`); } catch (e) { if (e.status === 404) return { title: 'Passport not found', html: html`<div class="container sec" style="max-width:640px"><div class="empty"><div class="big">❓</div><h2>Passport not found</h2><p>We couldn't find <span class="mono">${params.id}</span>. Check the ID or scan again.</p><a class="btn" href="#/scan">Scan again</a></div></div>` }; throw e; }
  const head = html`<section class="sec tight"><div class="container" style="max-width:680px">`;
  if (p.state === 'unassigned') return { title: 'Activate tag', html: html`${head}<div class="card center"><div style="font-size:3rem">🏷️</div><h2>This tag isn't activated yet</h2><p class="muted">${p.message}</p><p class="mono">${p.publicId}</p>${state.user ? html`<a class="btn" href="#/dashboard/products">Choose a product to link →</a>` : html`<a class="btn" href="#/login?next=${encodeURIComponent('/p/' + p.publicId)}">Sign in to activate</a>`}</div></div></section>` };
  if (p.state === 'revoked') return { title: 'Tag revoked', html: html`${head}<div class="alert bad"><b>⚠ Tag revoked</b><p style="margin:6px 0 0">${p.message}</p></div></div></section>` };
  const w = p.warranty; const cls = { active: 'ok', expiring: 'warn', expired: 'bad' }[w?.status];
  return { title: `${p.product.brand} passport`, html: html`${head}
    ${p.lost ? html`<div class="alert bad mb"><b>🚨 The owner has marked this item as lost.</b> Please leave a message below — the owner is notified and your details stay private unless you add them.</div>` : ''}
    <div class="passport"><div class="flex between" style="align-items:start"><div><span class="eyebrow">OWNORA product passport</span><h1 style="font-size:1.9rem;margin:6px 0 2px">${p.product.brand} ${p.product.name || ''}</h1><span class="muted">${p.product.model && p.product.model !== p.product.name ? p.product.model + ' · ' : ''}${title(p.product.category)}</span></div><div class="qr"><img alt="QR code for this passport" src="/api/v1/public/passport/${p.publicId}/qr.svg" style="width:100%;height:100%"></div></div>
      <div class="mt"><div class="row"><span class="muted">Passport ID</span><b class="mono">${p.publicId}</b></div><div class="row"><span class="muted">Registered</span><b>${dateFmt(p.registeredAt)}</b></div>
      ${w ? html`<div class="row"><span class="muted">Warranty</span><b><span class="pill ${cls}">${title(w.status)}</span> ${w.endDate ? 'to ' + dateFmt(w.endDate) : ''}</b></div>` : ''}
      <div class="row"><span class="muted">Evidence level</span><b>${title(p.evidence.level)}</b></div>${p.serviceCount != null ? html`<div class="row"><span class="muted">Service events</span><b>${p.serviceCount}</b></div>` : ''}</div>
      <p class="muted small mt">${p.evidence.note}</p></div>
    ${p.canMessage ? html`<form class="card form mt" id="mf"><h3>Found this item? Message the owner</h3><p class="muted small" style="margin:0">The owner is notified. Their phone and address are never shown.</p><div data-error></div>${field('Message', raw('<textarea name="message" required minlength="5" maxlength="500" placeholder="Where and when you found it…"></textarea>'))}${field('Your contact (optional)', raw('<input name="contact" maxlength="100" placeholder="Phone or email — only shared with the owner">'))}<input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true"><button class="btn">Send message</button></form>` : ''}
    <div class="flex wrap mt"><a class="btn sec" href="#/scan">Scan another</a><a class="btn ghost" href="#/register">Create your own passports →</a></div></div></section>`,
  mount(root) { const f = $('#mf', root); if (f) onSubmit(f, async (d) => { delete d.website; const r = await api(`/public/passport/${p.publicId}/message`, { method: 'POST', body: d }); f.outerHTML = `<div class="alert ok mt">${esc(r.message)}</div>`; }); } };
}
