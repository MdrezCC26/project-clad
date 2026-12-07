/*
 * Project page orders toolbar (Glass Steel): search, All / Quotes / Ordered filter, sort.
 * Plain DOM because React does not hydrate on the app proxy.
 *
 * Rows are `.project-clad-orders-shell__list > [data-projectclad-order-row]` and carry:
 *   data-pc-order-created-ms   number  (Date.getTime())
 *   data-pc-order-name         string  (lowercased)
 *   data-pc-order-subtotal     number
 *   data-pc-order-status-rank  number  (0..4: draft → delivered, 5 = unknown)
 *   data-pc-order-status       "quote" | "ordered"
 *   data-pc-order-search       lowercased haystack (same text the server's ?q= filter uses)
 *
 * Sorting moves the existing nodes, so open <details> and listeners survive. Filtering only
 * toggles `hidden`. The server already rendered rows in "recent" order with `?q=` applied.
 *
 * Also here, because they are small and page-local:
 *  - Edit-mode quantity steppers (`[data-pc-qty-step]`): nudge the sibling qty input and fire
 *    `input`/`change` so project-main.js and the dirty guard see a normal edit.
 *  - "+ New order" (`[data-pc-new-order-open]`): opens Edit project at its New order section.
 *  - Delivery "Change" (`[data-pc-delivery-change]`): opens that order's Delivery & status
 *    dialog by clicking its own action button.
 */
(function () {
  var cluster = document.querySelector('[data-projectclad-orders-sort-cluster]');
  var grid = document.querySelector('.project-clad-orders-shell__list');

  if (cluster instanceof HTMLElement && grid instanceof HTMLElement) {
    var searchInput = cluster.querySelector('[data-pc-orders-search]');
    var sortSelect = cluster.querySelector('[data-pc-orders-sort-select]');
    var countEl = cluster.querySelector('[data-pc-orders-count]');
    var emptyEl = document.querySelector('[data-pc-orders-empty]');
    var statusKey = 'all';

    var rows = function () {
      return Array.prototype.slice.call(
        grid.querySelectorAll(':scope > [data-projectclad-order-row]'),
      );
    };
    var total = rows().length;

    var num = function (el, attr) {
      var v = el.getAttribute(attr);
      return v == null ? 0 : Number(v) || 0;
    };
    var str = function (el, attr) {
      return (el.getAttribute(attr) || '').toString();
    };
    var recentFirst = function (a, b) {
      return num(b, 'data-pc-order-created-ms') - num(a, 'data-pc-order-created-ms');
    };
    var thenRecent = function (cmp) {
      return function (a, b) {
        var d = cmp(a, b);
        return d !== 0 ? d : recentFirst(a, b);
      };
    };
    var byName = function (a, b) {
      return str(a, 'data-pc-order-name').localeCompare(str(b, 'data-pc-order-name'), undefined, {
        sensitivity: 'base',
      });
    };

    var comparators = {
      recent: recentFirst,
      oldest: function (a, b) {
        return num(a, 'data-pc-order-created-ms') - num(b, 'data-pc-order-created-ms');
      },
      'name-asc': thenRecent(byName),
      'name-desc': thenRecent(function (a, b) {
        return byName(b, a);
      }),
      'total-desc': thenRecent(function (a, b) {
        return num(b, 'data-pc-order-subtotal') - num(a, 'data-pc-order-subtotal');
      }),
      'total-asc': thenRecent(function (a, b) {
        return num(a, 'data-pc-order-subtotal') - num(b, 'data-pc-order-subtotal');
      }),
      status: thenRecent(function (a, b) {
        return num(a, 'data-pc-order-status-rank') - num(b, 'data-pc-order-status-rank');
      }),
    };

    var applySort = function (key) {
      var ordered = rows().slice().sort(comparators[key] || recentFirst);
      for (var i = 0; i < ordered.length; i++) grid.appendChild(ordered[i]);
    };

    var applyFilter = function () {
      var q = searchInput instanceof HTMLInputElement ? searchInput.value.trim().toLowerCase() : '';
      var parts = q ? q.split(/\s+/) : [];
      var shown = 0;
      rows().forEach(function (row) {
        var hay = str(row, 'data-pc-order-search');
        var matchQ = parts.every(function (part) {
          return hay.indexOf(part) !== -1;
        });
        var matchStatus = statusKey === 'all' || str(row, 'data-pc-order-status') === statusKey;
        var show = matchQ && matchStatus;
        row.hidden = !show;
        if (show) shown++;
      });
      if (countEl) {
        countEl.textContent = shown === total ? String(total) : shown + ' of ' + total;
      }
      if (emptyEl instanceof HTMLElement) emptyEl.hidden = shown > 0;
    };

    var setStatus = function (key) {
      statusKey = key;
      var btns = cluster.querySelectorAll('[data-pc-orders-status]');
      for (var i = 0; i < btns.length; i++) {
        var on = btns[i].getAttribute('data-pc-orders-status') === key;
        btns[i].classList.toggle('is-active', on);
        btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      applyFilter();
    };

    cluster.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!(t instanceof Element)) t = t && t.parentElement;
      var btn = t && t.closest ? t.closest('[data-pc-orders-status]') : null;
      if (!btn) return;
      ev.preventDefault();
      setStatus(btn.getAttribute('data-pc-orders-status') || 'all');
    });

    if (sortSelect instanceof HTMLSelectElement) {
      sortSelect.addEventListener('change', function () {
        applySort(sortSelect.value);
      });
      /* Back/forward cache can restore a non-default choice. */
      if (sortSelect.value !== 'recent') applySort(sortSelect.value);
    }

    if (searchInput instanceof HTMLInputElement) {
      searchInput.addEventListener('input', applyFilter);
      /* Enter would submit nothing useful; keep focus in the box. */
      searchInput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') ev.preventDefault();
      });
      if (searchInput.value.trim()) applyFilter();
    }
  }

  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!(t instanceof Element)) t = t && t.parentElement;
    if (!t || !t.closest) return;

    var step = t.closest('[data-pc-qty-step]');
    if (step) {
      var wrap = step.parentElement;
      var input = wrap && wrap.querySelector('[data-projectclad-qty-input]');
      if (!(input instanceof HTMLInputElement)) return;
      ev.preventDefault();
      var next = Math.max(0, (parseInt(input.value, 10) || 0) + Number(step.getAttribute('data-pc-qty-step')));
      if (String(next) === input.value) return;
      input.value = String(next);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }

    var deliveryChange = t.closest('[data-pc-delivery-change]');
    if (deliveryChange) {
      ev.preventDefault();
      var jobId = deliveryChange.getAttribute('data-job-id') || '';
      var opts = document.querySelectorAll('[data-projectclad-delivery-options]');
      for (var i = 0; i < opts.length; i++) {
        if (opts[i].getAttribute('data-job-id') === jobId && opts[i] instanceof HTMLElement) {
          /* Change is about where this order is delivered, so it opens on Plan with
             "Delivery (this order)" selected, not the lifecycle-based default (staff otherwise
             land on Fulfillment once ordered). Nothing is saved until Save. The overrides are
             removed right after so the order's own Delivery button keeps its defaults. */
          opts[i].setAttribute('data-delivery-open-tab', 'plan');
          opts[i].setAttribute('data-delivery-open-mode', 'delivery');
          try {
            opts[i].click();
          } finally {
            opts[i].removeAttribute('data-delivery-open-tab');
            opts[i].removeAttribute('data-delivery-open-mode');
          }
          break;
        }
      }
      return;
    }

    var newOrder = t.closest('[data-pc-new-order-open]');
    if (newOrder) {
      ev.preventDefault();
      var opener = document.querySelector('.pc-od-hero [data-projectclad-edit-project-details]');
      if (opener instanceof HTMLElement) opener.click();
      /* The modal fades in; focus once it is laid out. */
      window.setTimeout(function () {
        var field = document.getElementById('edit-project-new-order-name');
        var section = field && field.closest('.project-clad-edit-project-modal__cell-new-order');
        if (section && section.scrollIntoView) section.scrollIntoView({ block: 'center' });
        if (field instanceof HTMLInputElement) field.focus({ preventScroll: true });
      }, 60);
    }
  });
})();

/*
 * Activity timeline + Project total actions (project page bottom section).
 *  - Comment composer (`[data-pc-comment-form]`): posts `add-comment` in the background
 *    (Accept: JSON) and puts the new comment at the top of the timeline — no reload.
 *  - Grouped events (`[data-pc-tl-toggle]`): Show / Hide the individual rows.
 *  - "Order all quotes" (`[data-pc-order-all-quotes]`): confirms, then posts the existing
 *    `confirm-order-now` request for each quote in turn (same request as each order's own
 *    Order now), stops on the first failure, and reloads to show the result.
 */
(function () {
  var TRANSPORT_PARAMS = [
    'shop',
    'signature',
    'path_prefix',
    'timestamp',
    'logged_in_customer_id',
    'logged_in_customer_email',
    'pc_nonce',
  ];

  /* Same URL project-main.js posts to: this page, minus proxy transport params, plus a nonce. */
  function postUrl() {
    var url = new URL(window.location.href);
    TRANSPORT_PARAMS.forEach(function (key) {
      url.searchParams.delete(key);
    });
    var nonce =
      window.crypto && typeof window.crypto.randomUUID === 'function'
        ? window.crypto.randomUUID().replace(/-/g, '')
        : Date.now().toString(36) + Math.random().toString(36).slice(2);
    url.searchParams.set('pc_nonce', nonce);
    return url.pathname + url.search;
  }

  function readJson(res) {
    return res.text().then(function (text) {
      var data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch (e) {
        data = null;
      }
      return { res: res, data: data };
    });
  }

  function reloadPage() {
    if (typeof window.pcReload === 'function') return window.pcReload({});
    window.location.reload();
    return true;
  }

  /* ---------------------------------------------------------------- comments */

  var COMMENT_ICON =
    '<span class="pc-od-tl__icon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" ' +
    'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
    'aria-hidden="true" focusable="false"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>' +
    '</svg></span>';

  function addCommentRow(body, createdAt) {
    var list = document.querySelector('[data-pc-timeline]');
    if (!list) return;
    var empty = list.querySelector('[data-pc-timeline-empty]');
    if (empty) empty.remove();

    var li = document.createElement('li');
    li.className = 'pc-od-tl__item pc-od-tl__item--comment pc-od-tl__item--new';
    li.innerHTML = COMMENT_ICON;

    var wrap = document.createElement('div');
    wrap.className = 'pc-od-tl__body';
    var meta = document.createElement('p');
    meta.className = 'pc-od-tl__meta pc-od-tl__meta--head';
    var author = document.createElement('span');
    author.className = 'pc-od-tl__author';
    author.textContent = 'You';
    var time = document.createElement('time');
    time.dateTime = createdAt || new Date().toISOString();
    time.title = new Date(time.dateTime).toLocaleString();
    time.textContent = 'Just now';
    meta.appendChild(author);
    meta.appendChild(document.createTextNode(' · '));
    meta.appendChild(time);
    var text = document.createElement('p');
    text.className = 'pc-od-tl__comment';
    text.textContent = body; /* textContent: never HTML; line breaks kept by CSS pre-wrap */
    wrap.appendChild(meta);
    wrap.appendChild(text);
    li.appendChild(wrap);
    list.insertBefore(li, list.firstChild);

    var scroller = list.closest('.pc-od-timeline__scroll');
    if (scroller) scroller.scrollTop = 0;
  }

  document.addEventListener('submit', function (ev) {
    var form = ev.target;
    if (!(form instanceof HTMLFormElement) || !form.hasAttribute('data-pc-comment-form')) return;
    ev.preventDefault();
    var textarea = form.querySelector('textarea[name="body"]');
    var button = form.querySelector('button[type="submit"]');
    var msg = form.querySelector('[data-pc-comment-msg]');
    var body = textarea instanceof HTMLTextAreaElement ? textarea.value.trim() : '';
    if (!body) {
      if (textarea) textarea.focus();
      return;
    }
    if (button) button.disabled = true;
    if (msg) msg.textContent = 'Posting…';

    fetch(postUrl(), {
      method: 'POST',
      headers: { Accept: 'application/json' },
      credentials: 'include',
      body: new FormData(form),
    })
      .then(readJson)
      .then(function (o) {
        if (!o.res.ok || !o.data || !o.data.ok) {
          throw new Error((o.data && o.data.error) || 'Could not post the comment.');
        }
        var c = o.data.comment || {};
        addCommentRow(c.body || body, c.createdAt);
        if (textarea) {
          textarea.value = '';
          textarea.defaultValue = '';
        }
        if (window.pcDirty && typeof window.pcDirty.forgetWithin === 'function') {
          window.pcDirty.forgetWithin(form);
        }
        if (msg) msg.textContent = '';
      })
      .catch(function (err) {
        if (msg) msg.textContent = (err && err.message) || 'Could not post the comment.';
      })
      .then(function () {
        if (button) button.disabled = false;
      });
  });

  /* ---------------------------------------------------------------- grouped events */

  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!(t instanceof Element)) t = t && t.parentElement;
    var toggle = t && t.closest ? t.closest('[data-pc-tl-toggle]') : null;
    if (!toggle) return;
    ev.preventDefault();
    var panel = document.getElementById(toggle.getAttribute('aria-controls') || '');
    if (!panel) return;
    var open = toggle.getAttribute('aria-expanded') === 'true';
    panel.hidden = open;
    toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
    toggle.textContent = open ? 'Show' : 'Hide';
  });

  /* ---------------------------------------------------------------- order all quotes */

  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!(t instanceof Element)) t = t && t.parentElement;
    var btn = t && t.closest ? t.closest('[data-pc-order-all-quotes]') : null;
    if (!(btn instanceof HTMLButtonElement) || btn.disabled) return;
    ev.preventDefault();

    var orders = [];
    try {
      orders = JSON.parse(btn.getAttribute('data-pc-orders') || '[]');
    } catch (e) {
      orders = [];
    }
    if (!orders.length) return;

    var main = document.querySelector('main[data-pc-can-place-shop-orders]');
    if (main && main.getAttribute('data-pc-can-place-shop-orders') !== '1') {
      var modal = document.querySelector('[data-projectclad-account-not-setup-modal]');
      if (modal instanceof HTMLElement) modal.style.display = 'flex';
      return;
    }

    var sum = orders.reduce(function (acc, o) {
      return acc + (Number(o.totalValue) || 0);
    }, 0);
    var money = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' });
    var lines = orders.map(function (o) {
      return '• ' + o.name + ' — ' + o.total;
    });
    var ok = window.confirm(
      'Place ' +
        orders.length +
        (orders.length === 1 ? ' order' : ' orders') +
        '?\n\n' +
        lines.join('\n') +
        '\n\nTotal: ' +
        money.format(sum) +
        ' (incl. HST)\n\nPlease make sure delivery details are correct on each order before placing.',
    );
    if (!ok) return;

    var status = btn.parentElement && btn.parentElement.querySelector('[data-pc-order-all-status]');
    var placed = [];
    btn.disabled = true;

    function step(i) {
      if (i >= orders.length) {
        if (status) status.textContent = 'All ' + placed.length + ' orders placed. Refreshing…';
        reloadPage();
        return;
      }
      var o = orders[i];
      if (status) status.textContent = 'Placing ' + (i + 1) + ' of ' + orders.length + ': ' + o.name + '…';
      fetch(postUrl(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          intent: 'confirm-order-now',
          jobId: o.id,
          fulfillmentMethod: o.hasDelivery ? 'delivery' : 'pickup',
          siteContactName: o.siteContactName,
          siteContactPhone: o.siteContactPhone,
        }),
      })
        .then(readJson)
        .then(function (r) {
          var err = (r.data && r.data.error) || null;
          if (!r.res.ok || err || !(r.data && r.data.ok)) {
            throw new Error(err || 'Request failed (' + r.res.status + ').');
          }
          placed.push(o.name);
          step(i + 1);
        })
        .catch(function (e) {
          window.alert(
            (placed.length
              ? 'Placed: ' + placed.join(', ') + '.\n\n'
              : 'No orders were placed.\n\n') +
              'Stopped at ' +
              o.name +
              ': ' +
              ((e && e.message) || 'Unable to confirm order.'),
          );
          if (placed.length) reloadPage();
          else {
            btn.disabled = false;
            if (status) status.textContent = '';
          }
        });
    }
    step(0);
  });
})();
