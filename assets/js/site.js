/* ============================================================
   Nullstack — shared front-end library
   Talks to the database only through the RPC functions, renders
   the site from the settings payload so every word, price and
   colour can be edited from the admin panel.
   ============================================================ */
(function () {
  'use strict';

  var cfg = window.NS_CONFIG || {};
  var BASE = String(cfg.supabaseUrl || '').replace(/\/+$/, '');
  var KEY = cfg.supabaseKey || '';
  var cache = null;

  var FALLBACK = {
    brand: 'Nullstack',
    tagline: 'Compute infrastructure',
    hero: {
      eyebrow: 'VIRTUAL PRIVATE SERVERS',
      title: 'Infrastructure that stays out of your way.',
      sub: 'Ten configurations, NVMe storage, a dedicated IPv4 and full root access on every plan.',
      ctaPrimary: 'View plans',
      ctaSecondary: 'Talk to an engineer'
    },
    sections: {},
    theme: {},
    contact: {},
    footer: {},
    billing: { quarterlyMonths: 3, annualMonths: 12, quarterlyDiscount: 0, annualDiscount: 0 },
    currency: 'USD'
  };

  function rpc(fn, args) {
    if (!BASE || !KEY) return Promise.reject(new Error('Site is not configured.'));
    return fetch(BASE + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': KEY,
        'Authorization': 'Bearer ' + KEY
      },
      body: JSON.stringify(args || {})
    }).then(function (res) {
      if (!res.ok) throw new Error('Request failed (' + res.status + ')');
      return res.json();
    });
  }

  function site(force) {
    if (cache && !force) return Promise.resolve(cache);
    return rpc('public_site').then(function (data) {
      cache = data || {};
      return cache;
    });
  }

  /* ---------- formatting ---------- */

  function money(value, currency) {
    var n = Number(value || 0);
    var frac = Math.round(n * 100) % 100 === 0 ? 0 : 2;
    var s = n.toLocaleString('en-US', { minimumFractionDigits: frac, maximumFractionDigits: 2 });
    return (currency === 'USD' || !currency ? '$' : currency + ' ') + s;
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function billingLabel(period) {
    return period === 'annual' ? 'Annual' : period === 'quarterly' ? 'Quarterly' : 'Monthly';
  }

  function billingMonths(period, settings) {
    var b = (settings && settings.billing) || FALLBACK.billing;
    if (period === 'quarterly') return Number(b.quarterlyMonths) || 3;
    if (period === 'annual') return Number(b.annualMonths) || 12;
    return 1;
  }

  function billingDiscount(period, settings) {
    var b = (settings && settings.billing) || FALLBACK.billing;
    if (period === 'quarterly') return Number(b.quarterlyDiscount) || 0;
    if (period === 'annual') return Number(b.annualDiscount) || 0;
    return 0;
  }

  function quote(plan, period, settings) {
    var months = billingMonths(period, settings);
    var disc = billingDiscount(period, settings);
    var gross = Number(plan.price || 0) * months;
    var total = Math.round(gross * (1 - disc / 100) * 100) / 100;
    return { months: months, discount: disc, gross: gross, total: total };
  }

  /* ---------- theme ---------- */

  function hexToRgb(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (h.length !== 6 || /[^0-9a-f]/i.test(h)) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function shade(hex, amount) {
    var rgb = hexToRgb(hex);
    if (!rgb) return hex;
    var out = rgb.map(function (c) {
      var v = Math.round(c + (255 - c) * (amount / 100));
      return ('0' + Math.max(0, Math.min(255, v)).toString(16)).slice(-2);
    });
    return '#' + out.join('');
  }

  function inkFor(hex) {
    var rgb = hexToRgb(hex) || [79, 140, 255];
    var lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
    return lum > 0.62 ? '#0a0b0f' : '#ffffff';
  }

  function applyTheme(theme) {
    var t = theme || {};
    var root = document.documentElement;
    var accent = t.accent || '#4f8cff';
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-ink', inkFor(accent));
    if (t.bg) {
      root.style.setProperty('--bg', t.bg);
      root.style.setProperty('--bg-soft', shade(t.bg, 3));
      root.style.setProperty('--bg-card', shade(t.bg, 5));
      root.style.setProperty('--bg-elev', shade(t.bg, 8));
    }
    if (t.radius != null && t.radius !== '') {
      root.style.setProperty('--radius', Number(t.radius) + 'px');
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && t.bg) meta.setAttribute('content', t.bg);
  }

  /* ---------- chrome ---------- */

  function header(settings, activePage) {
    var host = document.getElementById('site-header');
    if (!host) return;
    var brand = settings.brand || FALLBACK.brand;
    var links = [
      { href: 'index.html#plans', label: 'Plans', key: 'plans' },
      { href: 'infrastructure.html', label: 'Infrastructure', key: 'infrastructure' },
      { href: 'contact.html', label: 'Contact', key: 'contact' }
    ];
    var nav = links.map(function (l) {
      return '<a href="' + l.href + '"' + (activePage === l.key ? ' aria-current="page"' : '') + '>' + esc(l.label) + '</a>';
    }).join('');
    host.className = 'site-header';
    host.innerHTML =
      '<div class="wrap">' +
        '<a class="brand" href="index.html"><span class="brand-mark" aria-hidden="true"></span>' + esc(brand) + '</a>' +
        '<button class="nav-toggle" id="nav-toggle" aria-label="Menu">Menu</button>' +
        '<nav class="nav" id="site-nav">' + nav +
          '<a class="nav-cta" href="index.html#plans">Get a server</a>' +
        '</nav>' +
      '</div>';
    var toggle = document.getElementById('nav-toggle');
    var navEl = document.getElementById('site-nav');
    if (toggle && navEl) {
      toggle.addEventListener('click', function () { navEl.classList.toggle('open'); });
    }
  }

  function footer(settings) {
    var host = document.getElementById('site-footer');
    if (!host) return;
    var brand = settings.brand || FALLBACK.brand;
    var c = settings.contact || {};
    var note = (settings.footer && settings.footer.note) || '';
    var year = new Date().getFullYear();
    var contactBits = [];
    if (c.email) contactBits.push('<a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a>');
    if (c.phone) contactBits.push('<a href="tel:' + esc(String(c.phone).replace(/\s/g, '')) + '">' + esc(c.phone) + '</a>');
    if (c.whatsapp) contactBits.push('<a href="https://wa.me/' + esc(String(c.whatsapp).replace(/\D/g, '')) + '" rel="noopener">WhatsApp</a>');

    host.className = 'site-footer';
    host.innerHTML =
      '<div class="wrap">' +
        '<div class="footer-grid">' +
          '<div>' +
            '<a class="brand" href="index.html"><span class="brand-mark" aria-hidden="true"></span>' + esc(brand) + '</a>' +
            '<p class="small dim mt-16" style="max-width:38ch">' + esc(note) + '</p>' +
          '</div>' +
          '<div><h4>Platform</h4>' +
            '<a href="index.html#plans">Plans</a>' +
            '<a href="infrastructure.html">Infrastructure</a>' +
            '<a href="contact.html">Contact</a>' +
          '</div>' +
          '<div><h4>Talk to us</h4>' + (contactBits.join('') || '<p class="dim small">—</p>') + '</div>' +
        '</div>' +
        '<div class="footer-bottom"><span>© ' + year + ' ' + esc(brand) + '</span><span>' + esc(settings.tagline || '') + '</span></div>' +
      '</div>';
  }

  function setMeta(settings, pageTitle) {
    var brand = settings.brand || FALLBACK.brand;
    document.title = pageTitle ? pageTitle + ' — ' + brand : brand + ' — ' + (settings.tagline || '');
    var desc = document.querySelector('meta[name="description"]');
    if (desc && settings.hero && settings.hero.sub) desc.setAttribute('content', settings.hero.sub);
  }

  /* ---------- plan rendering ---------- */

  function specRows(plan) {
    var rows = [
      ['vCPU', plan.cpu],
      ['Memory', plan.ram],
      ['Storage', plan.storage],
      ['Bandwidth', plan.bandwidth],
      ['IPv4', plan.ipv4],
      ['Location', plan.location],
      ['Support', plan.support]
    ];
    return rows.filter(function (r) { return r[1]; }).map(function (r) {
      return '<div class="spec"><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>';
    }).join('');
  }

  function planCard(plan, settings) {
    var href = 'plan.html?id=' + encodeURIComponent(plan.slug);
    return '' +
      '<article class="plan' + (plan.featured ? ' featured' : '') + '">' +
        '<div class="plan-top">' +
          '<div><div class="plan-name">' + esc(plan.name) + '</div><div class="plan-tag">' + esc(plan.tagline || '') + '</div></div>' +
          (plan.featured ? '<span class="badge">Popular</span>' : '') +
        '</div>' +
        '<div class="price"><span class="amt">' + money(plan.price, settings.currency) + '</span><span class="per">/ month</span></div>' +
        '<dl class="specs">' + specRows(plan) + '</dl>' +
        '<a class="btn btn-ghost btn-block" href="' + href + '">Configure ' + esc(plan.name) + '</a>' +
      '</article>';
  }

  /* ---------- boot ---------- */

  function boot(options) {
    options = options || {};
    return site().then(function (data) {
      var settings = data.settings || FALLBACK;
      settings.billing = settings.billing || FALLBACK.billing;
      applyTheme(settings.theme);
      header(settings, options.activePage);
      footer(settings);
      if (!options.keepTitle) setMeta(settings, options.title);
      return { settings: settings, plans: data.plans || [] };
    }).catch(function (err) {
      applyTheme({});
      header(FALLBACK, options.activePage);
      footer(FALLBACK);
      var host = document.querySelector('[data-page-error]');
      if (host) {
        host.innerHTML = '<div class="notice">Could not load live content right now. Please refresh in a moment.</div>';
      }
      throw err;
    });
  }

  window.NS = {
    rpc: rpc,
    site: site,
    boot: boot,
    money: money,
    esc: esc,
    quote: quote,
    billingLabel: billingLabel,
    billingMonths: billingMonths,
    billingDiscount: billingDiscount,
    applyTheme: applyTheme,
    planCard: planCard,
    specRows: specRows,
    header: header,
    footer: footer,
    FALLBACK: FALLBACK
  };
})();
