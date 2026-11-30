
(function() {
  /* Routes the approval reloads through pc-dirty-guard.js so anything typed elsewhere on
     the page is stashed first; falls back to a plain reload if that script is missing. */
  function pcGuardedReload(options) {
    if (typeof window.pcReload === 'function') return window.pcReload(options);
    var opts = options || {};
    if (opts.mode === 'assign' && opts.href) window.location.href = opts.href;
    else window.location.reload();
    return true;
  }

  /* Every row is rendered server-side and paged here, 10 per page. Search, filters and sort
     run across the whole set; paging only picks which slice of the matches is shown. */
  var PAGE_SIZE = 10; /* keep in sync with PROJECTS_PAGE_SIZE in apps.project-clad.projects.tsx */

  var root = document.querySelector('.project-clad-page--projects');
  var controlsRoot = root && root.querySelector('.project-clad-projects-controls-grid');
  var grid = root && root.querySelector('.project-clad-grid');
  if (controlsRoot && grid) {
    var searchInput = controlsRoot.querySelector('[data-pc-search]');
    var summary = root && root.querySelector('.project-clad-projects-summary');
    var pager = root && root.querySelector('[data-pc-pager]');
    var listTop = root && root.querySelector('.pc-plist');
    var ui = {
      status: 'all',
      view: 'all',
      sort: 'recent',
      page: 0,
      q:
        searchInput && 'value' in searchInput
          ? String(searchInput.value || '').trim().toLowerCase()
          : ''
    };
    function getCards() {
      return Array.prototype.slice.call(grid.querySelectorAll('[data-pc-project-card="1"]'));
    }
    function setActive(groupAttr, value) {
      controlsRoot.querySelectorAll('[' + groupAttr + ']').forEach(function(btn) {
        if (!(btn instanceof Element)) return;
        if (btn.getAttribute(groupAttr) === value) btn.classList.add('is-active');
        else btn.classList.remove('is-active');
      });
    }
    function matches(card) {
      var viaCompany = card.getAttribute('data-pc-via-company') === '1';
      var isOwner = card.getAttribute('data-pc-owner') === '1';
      var pending = Number(card.getAttribute('data-pc-pending-approvals') || '0');
      var projApproval = card.getAttribute('data-pc-project-approval-pending') === '1';
      var searchHay = (card.getAttribute('data-pc-search') || '').toLowerCase();
      if (ui.status === 'approval' && !projApproval && pending <= 0) return false;
      if (ui.view === 'mine' && !isOwner) return false;
      if (ui.view === 'company' && !viaCompany) return false;
      if (ui.q && searchHay.indexOf(ui.q) === -1) return false;
      return true;
    }
    function comparator(a, b) {
      var aCreated = Number(a.getAttribute('data-pc-created-at') || '0');
      var bCreated = Number(b.getAttribute('data-pc-created-at') || '0');
      if (ui.sort === 'newest') return bCreated - aCreated;
      if (ui.sort === 'oldest') return aCreated - bCreated;
      if (ui.sort === 'name') {
        var an = a.getAttribute('data-pc-name') || '';
        var bn = b.getAttribute('data-pc-name') || '';
        return an.localeCompare(bn);
      }
      if (ui.sort === 'orders') {
        var ao = Number(a.getAttribute('data-pc-orders') || '0');
        var bo = Number(b.getAttribute('data-pc-orders') || '0');
        if (bo !== ao) return bo - ao;
        return bCreated - aCreated;
      }
      /* recent: own projects first, then latest activity (an order added — quotes and drafts
         included — a timeline event, or a comment), then created */
      var aOwner = a.getAttribute('data-pc-owner') === '1' ? 0 : 1;
      var bOwner = b.getAttribute('data-pc-owner') === '1' ? 0 : 1;
      if (aOwner !== bOwner) return aOwner - bOwner;
      var aActive = Number(a.getAttribute('data-pc-last-activity-at') || '0');
      var bActive = Number(b.getAttribute('data-pc-last-activity-at') || '0');
      if (aActive !== bActive) return bActive - aActive;
      return bCreated - aCreated;
    }
    function writeSummary() {
      if (!summary) return;
      var cards = getCards();
      var pv = 0;
      var ov = 0;
      var av = 0;
      cards.forEach(function(card) {
        if (!matches(card)) return;
        pv += 1;
        ov += Number(card.getAttribute('data-pc-orders') || '0');
        av += Number(card.getAttribute('data-pc-pending-approvals') || '0');
      });
      function setVal(key, n) {
        var el = summary.querySelector('[data-pc-summary-value="' + key + '"]');
        if (el) el.textContent = String(n);
      }
      setVal('projects', pv);
      setVal('orders', ov);
      setVal('approvals', av);
      var apprEl = summary.querySelector('.project-clad-projects-summary__stat--approvals');
      if (apprEl) {
        if (av === 0) apprEl.classList.add('project-clad-projects-summary__stat--dim');
        else apprEl.classList.remove('project-clad-projects-summary__stat--dim');
      }
    }
    /* Changing what is being filtered goes back to page 1 — the old page number means nothing
       against a different set of matches. */
    function resetPage() {
      ui.page = 0;
    }
    /* Page numbers to show: always first and last, the current page and its neighbours, and
       null where a run is skipped (rendered as an ellipsis). */
    function pageList(current, total) {
      var out = [];
      for (var i = 0; i < total; i++) {
        if (i === 0 || i === total - 1 || Math.abs(i - current) <= 1) out.push(i);
        else if (out[out.length - 1] !== null) out.push(null);
      }
      return out;
    }
    function pagerButton(label, page, opts) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pc-pager__btn' + (opts.cls ? ' ' + opts.cls : '');
      b.setAttribute('data-pc-page', String(page));
      b.setAttribute('data-projectclad-no-transition', '');
      if (opts.label) b.setAttribute('aria-label', opts.label);
      if (opts.current) b.setAttribute('aria-current', 'page');
      if (opts.disabled) b.disabled = true;
      b.textContent = label;
      return b;
    }
    function renderPager(matchedCount) {
      if (!(pager instanceof HTMLElement)) return;
      var total = Math.ceil(matchedCount / PAGE_SIZE);
      pager.innerHTML = '';
      if (total <= 1) {
        pager.hidden = true;
        return;
      }
      pager.hidden = false;
      var from = ui.page * PAGE_SIZE + 1;
      var to = Math.min(matchedCount, (ui.page + 1) * PAGE_SIZE);
      var status = document.createElement('p');
      status.className = 'pc-pager__status';
      status.textContent = 'Showing ' + from + '\u2013' + to + ' of ' + matchedCount;
      var list = document.createElement('div');
      list.className = 'pc-pager__pages';
      list.appendChild(pagerButton('\u2039', ui.page - 1, {
        cls: 'pc-pager__btn--step', label: 'Previous page', disabled: ui.page === 0
      }));
      pageList(ui.page, total).forEach(function(n) {
        if (n === null) {
          var gap = document.createElement('span');
          gap.className = 'pc-pager__gap';
          gap.setAttribute('aria-hidden', 'true');
          gap.textContent = '\u2026';
          list.appendChild(gap);
          return;
        }
        list.appendChild(pagerButton(String(n + 1), n, {
          label: 'Page ' + (n + 1), current: n === ui.page
        }));
      });
      list.appendChild(pagerButton('\u203a', ui.page + 1, {
        cls: 'pc-pager__btn--step', label: 'Next page', disabled: ui.page >= total - 1
      }));
      pager.appendChild(status);
      pager.appendChild(list);
    }
    function apply() {
      var cards = getCards();
      var ordered = cards.slice().sort(comparator);
      var matchedCount = ordered.filter(matches).length;
      /* Stay in range if the set shrank under the current page. */
      var lastPage = Math.max(0, Math.ceil(matchedCount / PAGE_SIZE) - 1);
      if (ui.page > lastPage) ui.page = lastPage;
      var start = ui.page * PAGE_SIZE;
      var end = start + PAGE_SIZE;
      var index = 0;
      ordered.forEach(function(card) {
        var visible = false;
        if (matches(card)) {
          visible = index >= start && index < end;
          index += 1;
        }
        card.style.display = visible ? '' : 'none';
        grid.appendChild(card);
      });
      renderPager(matchedCount);
      setActive('data-pc-status', ui.status);
      setActive('data-pc-view', ui.view);
      setActive('data-pc-sort', ui.sort);
      /* Narrow-screen sort button shows the active option's label. */
      var sortCurrent = controlsRoot.querySelector('[data-pc-sort-current]');
      var activeSort = controlsRoot.querySelector('[data-pc-sort="' + ui.sort + '"]');
      if (sortCurrent && activeSort) sortCurrent.textContent = activeSort.textContent || '';
      /* Only offer the reset once something is actually filtered. */
      var resetEl = controlsRoot.querySelector('[data-pc-reset]');
      if (resetEl instanceof HTMLElement) {
        var isFiltered =
          Boolean(ui.q) ||
          ui.status !== 'all' ||
          ui.view !== 'all' ||
          ui.sort !== 'recent';
        resetEl.style.display = isFiltered ? '' : 'none';
      }
      writeSummary();
    }
    controlsRoot.addEventListener('click', function(ev) {
      var target = ev.target;
      if (target && target.nodeType === Node.TEXT_NODE) target = target.parentElement;
      if (!(target instanceof Element)) return;
      var statusBtn = target.closest('[data-pc-status]');
      if (statusBtn) {
        ev.preventDefault();
        ui.status = statusBtn.getAttribute('data-pc-status') || 'all';
        resetPage();
        apply();
        return;
      }
      var viewBtn = target.closest('[data-pc-view]');
      if (viewBtn) {
        ev.preventDefault();
        ui.view = viewBtn.getAttribute('data-pc-view') || 'all';
        resetPage();
        apply();
        return;
      }
      var sortBtn = target.closest('[data-pc-sort]');
      if (sortBtn) {
        ev.preventDefault();
        ui.sort = sortBtn.getAttribute('data-pc-sort') || 'recent';
        var sortMenu = sortBtn.closest('[data-pc-sort-menu]');
        if (sortMenu) sortMenu.removeAttribute('open');
        resetPage();
        apply();
        return;
      }
      var resetBtn = target.closest('[data-pc-reset]');
      if (resetBtn) {
        ev.preventDefault();
        ui.status = 'all';
        ui.view = 'all';
        ui.sort = 'recent';
        ui.q = '';
        if (searchInput && 'value' in searchInput) searchInput.value = '';
        resetPage();
        apply();
      }
    }, true);
    /* The sort menu is a <details>; close it on an outside click or Escape like a menu. */
    document.addEventListener('click', function(ev) {
      var menu = controlsRoot.querySelector('[data-pc-sort-menu][open]');
      if (menu && ev.target instanceof Node && !menu.contains(ev.target)) menu.removeAttribute('open');
    });
    document.addEventListener('keydown', function(ev) {
      if (ev.key !== 'Escape') return;
      var menu = controlsRoot.querySelector('[data-pc-sort-menu][open]');
      if (!menu) return;
      menu.removeAttribute('open');
      var summaryEl = menu.querySelector('summary');
      if (summaryEl) summaryEl.focus();
    });
    if (searchInput) {
      searchInput.addEventListener('input', function() {
        ui.q = String(searchInput.value || '').trim().toLowerCase();
        resetPage();
        apply();
      });
    }
    if (pager) {
      pager.addEventListener('click', function(ev) {
        var target = ev.target;
        if (!(target instanceof Element)) return;
        var btn = target.closest('[data-pc-page]');
        if (!btn || btn.disabled) return;
        ev.preventDefault();
        var next = Number(btn.getAttribute('data-pc-page'));
        if (!isFinite(next) || next === ui.page) return;
        ui.page = next;
        apply();
        /* Bring the top of the list back into view if it scrolled off. */
        if (listTop && listTop.getBoundingClientRect().top < 0) {
          var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          listTop.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        }
        /* The pager re-rendered under the pointer; keep keyboard focus in it. */
        var focusTarget =
          pager.querySelector('[aria-current="page"]') ||
          pager.querySelector('.pc-pager__btn:not([disabled])');
        if (focusTarget) focusTarget.focus({ preventScroll: true });
      });
    }
    apply();
  }

  document.querySelectorAll('[data-projectclad-submit-approval]').forEach(function(form) {
    if (!(form instanceof HTMLFormElement)) return;
    form.addEventListener('submit', function(e) {
      e.preventDefault();
      var projectId = form.getAttribute('data-project-id');
      var msgEl = form.querySelector('[data-projectclad-approval-message]');
      function setMsg(t) { if (msgEl) msgEl.textContent = t || ''; }
      setMsg('');
      var intent = form.getAttribute('data-intent') || 'submit-for-approval';

      /* Disable while in flight — the request round-trips and then reloads, so an active button
         reads as "nothing happened" and invites a duplicate submit. */
      var submitters = Array.prototype.slice.call(form.elements).filter(function(el) {
        if (el.disabled) return false;
        return (el.tagName === 'BUTTON' || el.tagName === 'INPUT') && el.type === 'submit';
      });
      var navigating = false;
      function setBusy(busy) {
        form.setAttribute('aria-busy', busy ? 'true' : 'false');
        submitters.forEach(function(el) { el.disabled = busy; });
      }
      function release() { if (!navigating) setBusy(false); }
      setBusy(true);

      var url = '/apps/project-clad/api/project-actions?intent=' + encodeURIComponent(intent) + '&projectId=' + encodeURIComponent(projectId);
      fetch(url, { credentials: 'include' }).then(function(r) {
        return r.json().then(function(data) {
          if (!r.ok && data?.redirectTo) {
            /* pcGuardedReload returns false when a discard prompt is declined; the button
               must come back out of its busy state in that case. */
            navigating = pcGuardedReload({
              mode: 'assign',
              href: data.redirectTo,
              except: form,
            });
            return;
          }
          return { response: r, data: data };
        });
      }).then(function(result) {
        if (!result) return;
        var data = result.data;
        if (data.ok) {
          setMsg(intent === 'cancel-approval-request' ? 'Approval request cancelled.' : 'Approval request sent.');
          navigating = pcGuardedReload({ except: form });
        } else {
          setMsg(data.error || '');
        }
      }).catch(function() { setMsg('Unable to send.'); }).then(release, release);
    });
  });
})();
          