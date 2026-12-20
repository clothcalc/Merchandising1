(function () {
  var body = document.body;
  var active = body.getAttribute('data-screen') || '';
  var platform = body.getAttribute('data-platform') === '1';
  var icons = {
    home: '<path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9.7V20h13V9.7"/><path d="M9.5 20v-5.5h5V20"/>',
    network: '<circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="6" r="2.2"/><circle cx="12" cy="18" r="2.2"/><path d="M8.1 6h7.8M7.2 7.9l3.6 7.9M16.8 7.9l-3.6 7.9"/>',
    demand: '<rect x="5" y="4" width="14" height="17" rx="1.8"/><path d="M9 4V2.8h6V4M8.5 9.5h7M8.5 13h7M8.5 16.5h4.5"/>',
    planning: '<rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><path d="M8 13h2M14 13h2M8 17h2M14 17h2"/>',
    followups: '<path d="M4 5.5h16v11H9.5L4 20V5.5Z"/><path d="m8 11 2.5 2.5L16 8"/>',
    samples: '<path d="m12 3.5 8.5 4.6L12 12.7 3.5 8.1 12 3.5Z"/><path d="m4 12 8 4.4 8-4.4M4 15.9l8 4.4 8-4.4"/>',
    production: '<path d="M3 21V9.5L9 7v4.5L15 9v4h6v8H3Z"/><path d="M6.5 17h2M11 17h2M15.5 17h2M3 21h18"/>',
    logistics: '<path d="M3 6h11v11H3zM14 9.5h4l3 3.2V17h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    reports: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-5M12 16V7M16 16v-8"/>',
    settings: '<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="17" r="2"/>',
    companies: '<path d="M4 21V4h10v17M14 9h6v12M7 8h4M7 12h4M7 16h4M17 13h1M17 17h1"/>',
    plans: '<path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/>',
    subscriptions: '<rect x="4" y="7" width="16" height="10" rx="2"/><path d="M8 11h8M9 17v2M15 17v2"/>',
    licenses: '<circle cx="12" cy="8" r="3"/><path d="M6 20c.8-3 3-4.5 6-4.5s5.2 1.5 6 4.5"/>',
    payments: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h4"/>',
    emails: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
    audit: '<path d="M5 4h14v16H5zM8 9h8M8 13h8M8 17h5"/>'
  };
  var tenantItems = [
    ['dashboard', 'home', 'Dashboard'],
    ['network', 'network', 'Buyers, factories, suppliers'],
    ['demand', 'demand', 'Inquiry, costing and quotations'],
    ['planning', 'planning', 'T&amp;A planning'],
    ['followups', 'followups', 'Follow-ups and approvals'],
    ['samples', 'samples', 'Samples and materials'],
    ['production', 'production', 'Production and quality'],
    ['logistics', 'logistics', 'Shipment and payment'],
    ['reports', 'reports', 'Reports and analytics'],
    ['admin', 'settings', 'Platform admin']
  ];
  var platformItems = [
    ['admin', 'reports', 'Overview'],
    ['companies', 'companies', 'Companies'],
    ['plans', 'plans', 'Plans'],
    ['subscriptions', 'subscriptions', 'Subscriptions'],
    ['licenses', 'licenses', 'Licenses'],
    ['payments', 'payments', 'Payments'],
    ['emails', 'emails', 'Email'],
    ['audit', 'audit', 'Audit'],
    ['settings', 'settings', 'Settings']
  ];
  var items = platform ? platformItems : tenantItems;
  var nav = document.getElementById('rail-nav');
  if (nav) {
    nav.innerHTML = items.map(function (item) {
      var cls = 'rail-item' + (item[0] === active ? ' active' : '');
      return '<a class="' + cls + '" href="#" title="' + item[2] + '" aria-label="' + item[2] + '"' + (item[0] === active ? ' aria-current="page"' : '') + '>' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + icons[item[1]] + '</svg></a>';
    }).join('');
  }
  var railBottom = document.getElementById('rail-bottom');
  if (railBottom) {
    var initials = body.getAttribute('data-initials') || 'NJ';
    railBottom.innerHTML = '<div class="rail-status" title="Workspace active"></div><div class="rail-avatar">' + initials + '</div>';
  }
  var topbar = document.getElementById('topbar');
  if (topbar) {
    var ws = body.getAttribute('data-workspace') || 'ABC Garments Ltd.';
    var mode = body.getAttribute('data-mode') || 'Factory workspace';
    var mark = body.getAttribute('data-workspace-mark') || 'AB';
    var search = body.getAttribute('data-search') || 'Search buyers, orders, styles, docs...';
    var userInitials = body.getAttribute('data-initials') || 'NJ';
    var plan = body.getAttribute('data-plan');
    var searchSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4 4"/></svg>';
    var chevronSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
    var bellSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 17.5h11l-1.2-1.8V10a4.3 4.3 0 0 0-8.6 0v5.7l-1.2 1.8Z"/><path d="M10 20.2a2.2 2.2 0 0 0 4 0"/></svg>';
    var planHtml = plan ? '<span class="plan-pill">' + plan + '</span>' : '';
    topbar.innerHTML =
      '<div class="workspace-switch">' +
        '<div class="workspace-badge">' + mark + '</div>' +
        '<div><div class="workspace-name">' + ws + '</div><div class="workspace-mode">' + mode + '</div></div>' +
        '<span class="chevron">' + chevronSvg + '</span>' +
      '</div>' +
      '<div class="search">' + searchSvg + '<span>' + search + '</span><span class="key">Ctrl K</span></div>' +
      '<div class="topbar-right">' + planHtml +
        '<button class="icon-btn" type="button" aria-label="Notifications">' + bellSvg + '<i class="notif-dot"></i></button>' +
        '<div class="avatar">' + userInitials + '</div>' +
      '</div>';
  }
  if (location.search.indexOf('debug') !== -1) {
    window.setTimeout(function () {
      function box(el) {
        var r = el.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) };
      }
      function idOf(el) {
        var cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).join('.') : '';
        return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (cls ? '.' + cls : '');
      }
      var main = document.querySelector('.main');
      var data = {
        viewport: [window.innerWidth, window.innerHeight],
        doc: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
        main: main ? { clientH: main.clientHeight, scrollH: main.scrollHeight, clientW: main.clientWidth, scrollW: main.scrollWidth, box: box(main) } : null,
        blocks: [],
        panels: [],
        clipped: [],
        outOfView: []
      };
      if (main) {
        Array.prototype.forEach.call(main.children, function (el) {
          data.blocks.push({ el: idOf(el), box: box(el) });
        });
      }
      Array.prototype.forEach.call(document.querySelectorAll('.main .panel'), function (el) {
        data.panels.push({ el: idOf(el), box: box(el), clientH: el.clientHeight, scrollH: el.scrollHeight, clientW: el.clientWidth, scrollW: el.scrollWidth });
      });
      var all = document.querySelectorAll('body *');
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        if (el.id === '__gmms_metrics') continue;
        var cs = getComputedStyle(el);
        var clipY = cs.overflowY === 'hidden' || cs.overflowY === 'clip';
        var clipX = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
        if (((clipY && el.scrollHeight > el.clientHeight + 1) || (clipX && el.scrollWidth > el.clientWidth + 1)) && data.clipped.length < 35) {
          data.clipped.push({ el: idOf(el), ch: el.clientHeight, sh: el.scrollHeight, cw: el.clientWidth, sw: el.scrollWidth, ox: cs.overflowX, oy: cs.overflowY });
        }
        var r = el.getBoundingClientRect();
        if ((r.bottom > 1001 || r.right > 1601) && r.width > 0 && r.height > 0 && data.outOfView.length < 25) {
          data.outOfView.push({ el: idOf(el), box: box(el) });
        }
      }
      var pre = document.createElement('pre');
      pre.id = '__gmms_metrics';
      pre.style.position = 'fixed';
      pre.style.left = '0';
      pre.style.top = '0';
      pre.style.zIndex = '100000';
      pre.style.margin = '0';
      pre.style.padding = '6px';
      pre.style.background = '#fff';
      pre.style.fontSize = '10px';
      pre.style.maxWidth = '1560px';
      pre.style.maxHeight = '900px';
      pre.style.overflow = 'auto';
      pre.textContent = JSON.stringify(data);
      document.body.appendChild(pre);
    }, 400);
  }
})();
