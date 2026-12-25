/* ============================================================
   Nullstack — admin panel
   The code never leaves the browser in clear text: it is hashed
   with SHA-256 and every call carries the hash, which the
   database compares against the stored hash.
   ============================================================ */
(function () {
  'use strict';

  var STORE_KEY = 'ns.admin.hash';
  var STATUSES = ['new', 'contacted', 'paid', 'provisioning', 'active', 'cancelled'];
  var STATUS_LABEL = { new: 'Received', contacted: 'Contacted', paid: 'Paid', provisioning: 'Provisioning', active: 'Active', cancelled: 'Cancelled' };

  var state = { hash: null, settings: null, plans: [], orders: [], messages: [], draftPlans: [] };

  /* ---------- helpers ---------- */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function sha256(text) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }

  function esc(v) { return NS.esc(v); }
  function money(v, c) { return NS.money(v, c); }

  var toastTimer = null;
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  function getPath(obj, path) {
    return path.split('.').reduce(function (o, k) { return (o == null ? undefined : o[k]); }, obj);
  }

  function setPath(obj, path, value) {
    var parts = path.split('.');
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      if (cur[parts[i]] == null || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
  }

  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  /* ---------- auth ---------- */

  function showLogin(message) {
    $('#panel-view').classList.add('hide');
    $('#login-view').classList.remove('hide');
    var err = $('#login-error');
    if (message) { err.textContent = message; err.classList.remove('hide'); }
    else { err.classList.add('hide'); }
  }

  function showPanel() {
    $('#login-view').classList.add('hide');
    $('#panel-view').classList.remove('hide');
  }

  function login(code) {
    var btn = $('#login-btn');
    btn.disabled = true;
    btn.textContent = 'Checking…';
    return sha256(code).then(function (hash) {
      return NS.rpc('admin_login', { p_hash: hash }).then(function (res) {
        if (!res || !res.ok) throw new Error((res && res.error) || 'Incorrect code.');
        state.hash = hash;
        sessionStorage.setItem(STORE_KEY, hash);
        return load();
      });
    }).catch(function (err) {
      showLogin(err.message || 'Could not sign in.');
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'Unlock';
    });
  }

  function load() {
    return NS.rpc('admin_overview', { p_hash: state.hash }).then(function (res) {
      if (!res || !res.ok) {
        sessionStorage.removeItem(STORE_KEY);
        state.hash = null;
        showLogin('Session expired. Enter the code again.');
        return;
      }
      state.settings = res.settings || {};
      state.plans = res.plans || [];
      state.orders = res.orders || [];
      state.draftPlans = state.plans.slice();
      showPanel();
      renderAll();
      loadMessages();
    });
  }

  /* ---------- render ---------- */

  function renderAll() {
    renderOrders();
    renderMessages();
    renderPlans();
    fillContent();
    fillAppearance();
    $('#orders-pill').textContent = state.orders.length + (state.orders.length === 1 ? ' order' : ' orders');
    var brand = state.settings.brand || 'Nullstack';
    $('#panel-brand').textContent = brand;
    $('#login-brand').textContent = brand;
    document.title = 'Admin — ' + brand;
  }

  function renderOrders() {
    var filter = $('#order-filter').value;
    var list = state.orders.filter(function (o) { return filter === 'all' || o.status === filter; });
    var host = $('#orders-list');

    if (!list.length) {
      host.innerHTML = '<p class="small faint">No orders' + (filter === 'all' ? ' yet' : ' with this status') + '.</p>';
      return;
    }

    host.innerHTML = list.map(function (o) {
      var wa = String(o.phone || '').replace(/\D/g, '');
      return '' +
        '<div class="order-row" data-order-id="' + esc(o.id) + '">' +
          '<div class="line1">' +
            '<span class="code">' + esc(o.code) + '</span>' +
            '<span class="pill ' + esc(o.status) + '">' + esc(STATUS_LABEL[o.status] || o.status) + '</span>' +
            '<span>' + esc(o.plan_name) + '</span>' +
            '<span>' + esc(money(o.total, o.currency)) + '</span>' +
            '<span class="dim">' + esc(NS.billingLabel(o.billing)) + ' · ' + esc(o.months) + ' mo</span>' +
          '</div>' +
          '<div class="meta">' +
            '<span>' + esc(o.customer_name) + '</span>' +
            '<a href="mailto:' + esc(o.email) + '">' + esc(o.email) + '</a>' +
            '<a href="tel:' + esc(String(o.phone).replace(/\s/g, '')) + '">' + esc(o.phone) + '</a>' +
            (wa ? '<a href="https://wa.me/' + esc(wa) + '" target="_blank" rel="noopener">WhatsApp</a>' : '') +
            '<span class="faint">' + esc(fmtDate(o.created_at)) + '</span>' +
          '</div>' +
          (o.company || o.notes
            ? '<div class="meta">' + (o.company ? '<span>' + esc(o.company) + '</span>' : '') + (o.notes ? '<span>' + esc(o.notes) + '</span>' : '') + '</div>'
            : '') +
          '<div class="actions">' +
            '<label class="small faint mono">STATUS</label>' +
            '<select data-status-for="' + esc(o.id) + '">' +
              STATUSES.map(function (s) {
                return '<option value="' + s + '"' + (s === o.status ? ' selected' : '') + '>' + STATUS_LABEL[s] + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +
        '</div>';
    }).join('');
  }

  function loadMessages() {
    return NS.rpc('admin_customer_messages', { p_hash: state.hash }).then(function (res) {
      state.messages = Array.isArray(res) ? res : ((res && res.messages) || []);
      renderMessages();
    }).catch(function (err) {
      var host = $('#messages-list');
      if (host) host.innerHTML = '<p class="small faint">Could not load messages' + (err && err.message ? ': ' + esc(err.message) : '') + '.</p>';
    });
  }

  function renderMessages() {
    var host = $('#messages-list');
    if (!host) return;
    if (!state.messages.length) {
      host.innerHTML = '<p class="small faint">No messages yet.</p>';
      return;
    }
    host.innerHTML = state.messages.map(function (m) {
      return '' +
        '<div class="order-row" data-message-id="' + esc(m.id) + '">' +
          '<div class="line1">' +
            '<span>' + esc(m.name) + '</span>' +
            '<a href="mailto:' + esc(m.email) + '">' + esc(m.email) + '</a>' +
            '<span class="faint">' + esc(fmtDate(m.created_at)) + '</span>' +
          '</div>' +
          '<div class="meta"><span>' + esc(m.message) + '</span></div>' +
        '</div>';
    }).join('');
  }

  function planField(label, field, value, type, extra) {
    return '<div class="field"><label>' + esc(label) + '</label>' +
      '<input data-field="' + field + '" type="' + (type || 'text') + '" value="' + esc(value == null ? '' : value) + '"' + (extra || '') + '></div>';
  }

  function renderPlans() {
    var host = $('#plans-list');
    host.innerHTML = state.draftPlans.map(function (p, idx) {
      var features = Array.isArray(p.features) ? p.features.join(', ') : '';
      return '' +
        '<div class="card plan-editor" data-plan-index="' + idx + '">' +
          '<div class="card-head">' +
            '<h3>' + esc(p.name || 'New plan') + ' <span class="pill">' + esc(money(p.price, state.settings.currency)) + '</span></h3>' +
            '<div class="row-between" style="gap:8px">' +
              '<button class="btn btn-ghost" data-save-plan="' + idx + '" type="button">Save</button>' +
              '<button class="btn btn-ghost" data-delete-plan="' + idx + '" type="button">Delete</button>' +
            '</div>' +
          '</div>' +
          '<div class="grid-3">' +
            planField('Name', 'name', p.name) +
            planField('Slug (URL)', 'slug', p.slug) +
            planField('Price per month (USD)', 'price', p.price, 'number', ' step="0.01" min="0"') +
            planField('Tagline', 'tagline', p.tagline) +
            planField('vCPU', 'cpu', p.cpu) +
            planField('Memory', 'ram', p.ram) +
            planField('Storage', 'storage', p.storage) +
            planField('Bandwidth', 'bandwidth', p.bandwidth) +
            planField('IPv4', 'ipv4', p.ipv4) +
            planField('Location', 'location', p.location) +
            planField('Support', 'support', p.support) +
            planField('Order on page', 'sort', p.sort, 'number', ' step="1"') +
          '</div>' +
          '<div class="field"><label>Included extras (comma separated)</label><input data-field="features" type="text" value="' + esc(features) + '"></div>' +
          '<div class="grid-2">' +
            '<div class="field"><label>Highlight as popular</label>' +
              '<select data-field="featured"><option value="false"' + (!p.featured ? ' selected' : '') + '>No</option><option value="true"' + (p.featured ? ' selected' : '') + '>Yes</option></select></div>' +
            '<div class="field"><label>Visible on the site</label>' +
              '<select data-field="active"><option value="true"' + (p.active !== false ? ' selected' : '') + '>Yes</option><option value="false"' + (p.active === false ? ' selected' : '') + '>No</option></select></div>' +
          '</div>' +
        '</div>';
    }).join('');
  }

  /* ---------- content ---------- */

  function fillContent() {
    $$('#pane-content [data-path]').forEach(function (input) {
      var v = getPath(state.settings, input.dataset.path);
      input.value = v == null ? '' : v;
    });
    renderFeaturesEditor();
  }

  function renderFeaturesEditor() {
    var list = (state.settings.features || []);
    $('#features-editor').innerHTML = list.map(function (f, i) {
      return '<div class="grid-2" data-feature="' + i + '" style="align-items:end">' +
        '<div class="field"><label>Feature ' + (i + 1) + ' — title</label><input data-feature-title type="text" value="' + esc(f.title || '') + '"></div>' +
        '<div class="field"><label>Text</label>' +
          '<div style="display:flex;gap:8px"><input data-feature-text type="text" value="' + esc(f.text || '') + '">' +
          '<button class="btn btn-ghost" data-remove-feature="' + i + '" type="button">Remove</button></div>' +
        '</div>' +
      '</div>';
    }).join('') || '<p class="small faint">No features yet.</p>';
  }

  function collectContent() {
    var next = JSON.parse(JSON.stringify(state.settings || {}));
    $$('#pane-content [data-path]').forEach(function (input) {
      var path = input.dataset.path;
      var raw = input.value;
      var value = raw;
      if (input.type === 'number') value = raw === '' ? 0 : Number(raw);
      setPath(next, path, value);
    });
    var features = [];
    $$('#features-editor [data-feature]').forEach(function (row) {
      var title = $('[data-feature-title]', row).value.trim();
      var text = $('[data-feature-text]', row).value.trim();
      if (title || text) features.push({ title: title, text: text });
    });
    next.features = features;
    state.settings = next;
  }

  /* ---------- appearance ---------- */

  function fillAppearance() {
    var theme = state.settings.theme || {};
    var accent = theme.accent || '#4f8cff';
    var bg = theme.bg || '#08090c';
    $('#accent-color').value = accent;
    $('#accent-text').value = accent;
    $('#bg-color').value = bg;
    $('#bg-text').value = bg;
    $('#radius-input').value = theme.radius == null ? 10 : theme.radius;
    previewTheme();
  }

  function previewTheme() {
    NS.applyTheme({
      accent: $('#accent-text').value || '#4f8cff',
      bg: $('#bg-text').value || '#08090c',
      radius: $('#radius-input').value === '' ? 10 : Number($('#radius-input').value)
    });
  }

  function collectAppearance() {
    var next = JSON.parse(JSON.stringify(state.settings || {}));
    next.theme = {
      accent: $('#accent-text').value.trim() || '#4f8cff',
      bg: $('#bg-text').value.trim() || '#08090c',
      radius: $('#radius-input').value === '' ? 10 : Number($('#radius-input').value)
    };
    state.settings = next;
  }

  /* ---------- actions ---------- */

  function saveSettings(message) {
    return NS.rpc('admin_save_settings', { p_hash: state.hash, p_data: state.settings }).then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.error) || 'Could not save.');
      toast(message || 'Saved');
    }).catch(function (err) { toast(err.message || 'Could not save.'); });
  }

  function savePlan(index) {
    var card = $('[data-plan-index="' + index + '"]');
    if (!card) return;
    var plan = {};
    $$('[data-field]', card).forEach(function (input) {
      var field = input.dataset.field;
      if (field === 'features') {
        plan.features = input.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      } else if (field === 'featured' || field === 'active') {
        plan[field] = input.value === 'true';
      } else if (field === 'price' || field === 'sort') {
        plan[field] = input.value === '' ? 0 : Number(input.value);
      } else {
        plan[field] = input.value.trim();
      }
    });
    if (state.draftPlans[index].id) plan.id = state.draftPlans[index].id;

    NS.rpc('admin_save_plan', { p_hash: state.hash, p_plan: plan }).then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.error) || 'Could not save the plan.');
      toast('Plan saved');
      return load();
    }).catch(function (err) { toast(err.message || 'Could not save the plan.'); });
  }

  function deletePlan(index) {
    var plan = state.draftPlans[index];
    if (!plan) return;
    if (!plan.id) {
      state.draftPlans.splice(index, 1);
      renderPlans();
      return;
    }
    if (!confirm('Delete ' + (plan.name || 'this plan') + '? Orders that reference it keep their own copy of the name and price.')) return;
    NS.rpc('admin_delete_plan', { p_hash: state.hash, p_id: plan.id }).then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.error) || 'Could not delete.');
      toast('Plan deleted');
      return load();
    }).catch(function (err) { toast(err.message || 'Could not delete.'); });
  }

  function addPlan() {
    var template = state.draftPlans[0] || {};
    state.draftPlans.push({
      id: null, slug: '', name: 'New plan', tagline: '', price: 0,
      cpu: template.cpu || '', ram: template.ram || '', storage: '',
      bandwidth: '', ipv4: template.ipv4 || '1 dedicated',
      location: template.location || '', support: template.support || 'Standard',
      features: [], featured: false, active: true,
      sort: (state.draftPlans.reduce(function (m, p) { return Math.max(m, Number(p.sort) || 0); }, 0) + 10)
    });
    renderPlans();
    var cards = $$('.plan-editor');
    var last = cards[cards.length - 1];
    if (last) { last.scrollIntoView({ behavior: 'smooth', block: 'center' }); var input = $('[data-field="name"]', last); if (input) input.focus(); }
  }

  function setStatus(id, status) {
    NS.rpc('admin_set_status', { p_hash: state.hash, p_id: id, p_status: status }).then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.error) || 'Could not update.');
      var order = state.orders.filter(function (o) { return o.id === id; })[0];
      if (order) order.status = status;
      renderOrders();
      toast('Status updated');
    }).catch(function (err) { toast(err.message || 'Could not update.'); });
  }

  /* ---------- wiring ---------- */

  function wire() {
    $('#login-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var code = $('#code').value.trim();
      if (!code) return;
      login(code);
    });

    $('#signout-btn').addEventListener('click', function () {
      sessionStorage.removeItem(STORE_KEY);
      state.hash = null;
      showLogin();
      $('#code').value = '';
    });

    $$('.tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        $$('.tab').forEach(function (t) { t.classList.remove('active'); });
        tab.classList.add('active');
        $$('.pane').forEach(function (p) { p.classList.add('hide'); });
        $('#pane-' + tab.dataset.tab).classList.remove('hide');
      });
    });

    $('#order-filter').addEventListener('change', renderOrders);
    $('#refresh-btn').addEventListener('click', function () { load().then(function () { toast('Refreshed'); }); });
    $('#messages-refresh-btn').addEventListener('click', function () { loadMessages().then(function () { toast('Refreshed'); }); });

    $('#orders-list').addEventListener('change', function (e) {
      var sel = e.target.closest('[data-status-for]');
      if (sel) setStatus(sel.dataset.statusFor, sel.value);
    });

    $('#plans-list').addEventListener('click', function (e) {
      var save = e.target.closest('[data-save-plan]');
      if (save) return savePlan(Number(save.dataset.savePlan));
      var del = e.target.closest('[data-delete-plan]');
      if (del) return deletePlan(Number(del.dataset.deletePlan));
    });

    $('#add-plan-btn').addEventListener('click', addPlan);

    $('#add-feature-btn').addEventListener('click', function () {
      collectContent();
      state.settings.features = (state.settings.features || []).concat([{ title: '', text: '' }]);
      renderFeaturesEditor();
    });

    $('#features-editor').addEventListener('click', function (e) {
      var rm = e.target.closest('[data-remove-feature]');
      if (!rm) return;
      collectContent();
      state.settings.features.splice(Number(rm.dataset.removeFeature), 1);
      renderFeaturesEditor();
    });

    $('#save-content-btn').addEventListener('click', function () {
      collectContent();
      saveSettings('Content saved').then(fillContent);
    });

    ['accent-color', 'bg-color'].forEach(function (id) {
      $('#' + id).addEventListener('input', function () {
        var target = id === 'accent-color' ? '#accent-text' : '#bg-text';
        $(target).value = this.value;
        previewTheme();
      });
    });
    ['accent-text', 'bg-text'].forEach(function (id) {
      $('#' + id).addEventListener('input', function () {
        var colorId = id === 'accent-text' ? '#accent-color' : '#bg-color';
        if (/^#[0-9a-fA-F]{6}$/.test(this.value)) $(colorId).value = this.value;
        previewTheme();
      });
    });
    $('#radius-input').addEventListener('input', previewTheme);

    $('#save-appearance-btn').addEventListener('click', function () {
      collectAppearance();
      saveSettings('Appearance saved');
    });

    $('#code-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var errEl = $('#code-error');
      errEl.classList.add('hide');
      var cur = $('#cur-code').value;
      var next = $('#new-code').value;
      var next2 = $('#new-code2').value;

      function fail(msg) { errEl.textContent = msg; errEl.classList.remove('hide'); }
      if (next.length < 6) return fail('Use at least 6 characters.');
      if (next !== next2) return fail('The new codes do not match.');

      Promise.all([sha256(cur), sha256(next)]).then(function (hashes) {
        return NS.rpc('admin_change_code', { p_hash: hashes[0], p_new_hash: hashes[1] }).then(function (res) {
          if (!res || !res.ok) throw new Error(res && res.error === 'unauthorized' ? 'The current code is wrong.' : ((res && res.error) || 'Could not update the code.'));
          state.hash = hashes[1];
          sessionStorage.setItem(STORE_KEY, hashes[1]);
          $('#code-form').reset();
          toast('Access code updated');
        });
      }).catch(function (err) { fail(err.message || 'Could not update the code.'); });
    });
  }

  /* ---------- boot ---------- */

  document.addEventListener('DOMContentLoaded', function () {
    wire();
    NS.site().then(function (data) {
      var s = data.settings || {};
      NS.applyTheme(s.theme);
      $('#login-brand').textContent = s.brand || 'Nullstack';
      document.title = 'Admin — ' + (s.brand || 'Nullstack');
    }).catch(function () {});

    var stored = sessionStorage.getItem(STORE_KEY);
    if (stored) {
      state.hash = stored;
      load().catch(function () { showLogin(); });
    } else {
      showLogin();
    }
  });
})();
