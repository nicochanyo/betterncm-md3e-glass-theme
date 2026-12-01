/* ==========================================================================
   Context Menu Engine — MD3E Animated Frosted Glass Replacement for winhelper.popupMenu
   ========================================================================== */

MD3E.ContextMenu = (function () {
  var started = false;
  var hookTimer = null;
  var closeTimer = null;
  var subCloseTimer = null;
  var rootEl = null;
  var activeSubEl = null;
  var activeSubParentItem = null;
  var lastX = 0;
  var lastY = 0;
  var hasPointerPos = false;
  var lastPointerTarget = null;
  var activeTriggerAnchor = null;
  var activeTriggerPoint = null;
  var suppressedTrigger = null;
  var suppressedPoint = null;
  var suppressedUntil = 0;

  /**
   * Parse and sanitize NCM native popupMenu JSON payload, skipping hidden items
   * and collapsing leading/trailing/consecutive separators.
   */
  function parseMenuContent(raw) {
    var list = [];
    if (typeof raw === 'string') {
      try {
        list = JSON.parse(raw);
      } catch (e) {
        return [];
      }
    } else if (Array.isArray(raw)) {
      list = raw;
    }
    if (!Array.isArray(list)) return [];

    var clean = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || typeof item !== 'object') continue;
      if (item.menu === false) continue;

      if (item.separator) {
        if (clean.length === 0 || clean[clean.length - 1].separator) continue;
        clean.push({ separator: true });
        continue;
      }

      var copy = {};
      var keys = Object.keys(item);
      for (var k = 0; k < keys.length; k++) {
        copy[keys[k]] = item[keys[k]];
      }
      if (Array.isArray(item.children) && item.children.length > 0) {
        copy.children = parseMenuContent(item.children);
      } else {
        copy.children = null;
      }
      clean.push(copy);
    }

    while (clean.length > 0 && clean[clean.length - 1].separator) {
      clean.pop();
    }
    return clean;
  }

  /**
   * Dispatch clicked menu item back to NCM's Redux async:action/doAction saga
   * (matching 73.chunk.139f742 menuClick subscriber) and optional test hook.
   */
  function executeMenuAction(menuId) {
    if (menuId === undefined || menuId === null || menuId === '') return;

    if (typeof window.__MD3E_ON_MENU_CLICK__ === 'function') {
      try {
        window.__MD3E_ON_MENU_CLICK__(menuId);
      } catch (e) {}
    }

    var store = MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function'
      ? MD3E.MotionEngine.getReduxStore()
      : null;

    if (!store || typeof store.dispatch !== 'function') return;

    var idStr = String(menuId);
    var actionPayload = {
      data: {},
      actionId: null,
      isMenuTrigger: true
    };

    if (idStr.indexOf('menuPayload') !== -1) {
      try {
        var parsed = JSON.parse(idStr);
        actionPayload.actionId = parsed.actionId;
        var mp = parsed.menuPayload || {};
        if (mp.actionData) {
          actionPayload.data = mp.actionData;
          delete mp.actionData;
        }
        actionPayload.data.menuPayload = mp;
      } catch (e) {
        actionPayload.actionId = idStr;
      }
    } else {
      actionPayload.actionId = idStr;
    }

    if (actionPayload.actionId === 'favorite' && typeof document.querySelector === 'function') {
      try {
        actionPayload.originEventCurrentTarget = document.querySelector('#cell_common_right_button_option' + actionPayload.actionId);
      } catch (e) {}
    }

    try {
      store.dispatch({
        type: 'async:action/doAction',
        payload: actionPayload
      });
    } catch (e) {}
  }

  function hasAnyIcon(items) {
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.separator && (it.image_path || it.checked)) return true;
    }
    return false;
  }

  function sanitizeIconUrl(rawUrl) {
    return String(rawUrl || '').replace(/["'()\\\r\n]/g, '').trim();
  }

  function clearSubmenuTimer() {
    if (subCloseTimer !== null) {
      clearTimeout(subCloseTimer);
      subCloseTimer = null;
    }
  }

  function closeSubmenu() {
    clearSubmenuTimer();
    if (activeSubParentItem) {
      activeSubParentItem.classList.remove('is-active');
      activeSubParentItem = null;
    }
    if (activeSubEl && activeSubEl.parentNode) {
      activeSubEl.parentNode.removeChild(activeSubEl);
    }
    activeSubEl = null;
  }

  function scheduleSubmenuClose() {
    clearSubmenuTimer();
    subCloseTimer = setTimeout(function () {
      closeSubmenu();
    }, 90);
  }

  function buildMenuList(items, isSubmenu) {
    var box = document.createElement('div');
    box.className = isSubmenu ? 'md3e-ctx-submenu' : 'md3e-ctx-menu';
    box.setAttribute('role', 'menu');

    var scroll = document.createElement('div');
    scroll.className = 'md3e-ctx-scroll';
    box.appendChild(scroll);

    var showIcons = hasAnyIcon(items);

    for (var i = 0; i < items.length; i++) {
      (function (item) {
        if (item.separator) {
          var div = document.createElement('div');
          div.className = 'md3e-ctx-divider';
          scroll.appendChild(div);
          return;
        }

        var hasChildren = Array.isArray(item.children) && item.children.length > 0;
        var row = document.createElement('div');
        row.className = 'md3e-ctx-item';
        row.setAttribute('role', 'menuitem');
        if (item.enable === false) row.classList.add('is-disabled');
        if (hasChildren) row.classList.add('has-children');
        if (item.checked) row.classList.add('is-checked');

        if (showIcons) {
          var iconWrap = document.createElement('span');
          iconWrap.className = 'md3e-ctx-icon';
          if (item.checked) {
            iconWrap.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 8.5 6.5 12 13 4.5"></polyline></svg>';
          } else if (item.image_path) {
            var safeUrl = sanitizeIconUrl(item.image_path);
            if (safeUrl) {
              var maskSpan = document.createElement('span');
              maskSpan.className = 'md3e-ctx-icon-mask';
              maskSpan.style.webkitMaskImage = 'url("' + safeUrl + '")';
              maskSpan.style.maskImage = 'url("' + safeUrl + '")';
              iconWrap.appendChild(maskSpan);
            }
          }
          row.appendChild(iconWrap);
        }

        var label = document.createElement('span');
        label.className = 'md3e-ctx-label';
        label.textContent = item.text || '';
        row.appendChild(label);

        if (hasChildren) {
          var arrow = document.createElement('span');
          arrow.className = 'md3e-ctx-arrow';
          arrow.textContent = '›';
          row.appendChild(arrow);
        }

        if (!isSubmenu) {
          row.addEventListener('mouseenter', function () {
            if (hasChildren && item.enable !== false) {
              openSubmenu(item.children, row);
            } else {
              scheduleSubmenuClose();
            }
          });
        }

        if (!hasChildren && item.enable !== false) {
          row.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            var mid = item.menu_id !== undefined && item.menu_id !== null ? item.menu_id : item.action_id;
            closeMenu();
            executeMenuAction(mid);
          });
        } else if (hasChildren && item.enable !== false) {
          row.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            openSubmenu(item.children, row);
          });
        }

        scroll.appendChild(row);
      })(items[i]);
    }

    return box;
  }

  function openSubmenu(children, anchorRow) {
    clearSubmenuTimer();
    if (!rootEl || !anchorRow || !children || !children.length) return;
    if (activeSubParentItem === anchorRow && activeSubEl) return;

    closeSubmenu();
    activeSubParentItem = anchorRow;
    anchorRow.classList.add('is-active');

    var sub = buildMenuList(children, true);
    sub.addEventListener('mouseenter', clearSubmenuTimer);
    sub.addEventListener('mouseleave', scheduleSubmenuClose);
    rootEl.appendChild(sub);
    activeSubEl = sub;

    var aRect = anchorRow.getBoundingClientRect();
    var sRect = sub.getBoundingClientRect();
    var pMenu = anchorRow.closest ? anchorRow.closest('.md3e-ctx-menu') : null;
    var pLeft = pMenu && pMenu.style.left ? parseFloat(pMenu.style.left) : aRect.left;
    var pWidth = pMenu && pMenu.offsetWidth ? pMenu.offsetWidth : aRect.width;
    var pRight = pLeft + pWidth;
    var sw = sub.offsetWidth || sRect.width;
    var sh = sub.offsetHeight || sRect.height;
    var vw = window.innerWidth || 1280;
    var vh = window.innerHeight || 720;
    var pad = 12;

    var ox = 'left';
    var left = pRight + 6;
    if (left + sw + pad > vw) {
      left = Math.max(pad, pLeft - sw - 6);
      ox = 'right';
    }

    var oy = 'top';
    var top = aRect.top - 6;
    var maxBottom = aRect.top > vh - 180 ? vh - 96 : vh - pad;
    if (top + sh > maxBottom) {
      top = Math.max(pad, maxBottom - sh);
      oy = 'bottom';
    }
    top = Math.max(pad, top);

    sub.style.left = Math.round(left) + 'px';
    sub.style.top = Math.round(top) + 'px';
    sub.style.transformOrigin = ox + ' ' + oy;

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        if (activeSubEl === sub) sub.classList.add('is-open');
      });
    } else {
      sub.classList.add('is-open');
    }
  }

  function closeMenu(immediate) {
    clearSubmenuTimer();
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }

    var targetRoot = rootEl;
    activeTriggerAnchor = null;
    activeTriggerPoint = null;
    if (!targetRoot) {
      activeSubEl = null;
      activeSubParentItem = null;
      return;
    }

    if (immediate) {
      if (targetRoot.parentNode) targetRoot.parentNode.removeChild(targetRoot);
      rootEl = null;
      activeSubEl = null;
      activeSubParentItem = null;
      return;
    }

    var panels = targetRoot.querySelectorAll('.md3e-ctx-menu, .md3e-ctx-submenu');
    for (var i = 0; i < panels.length; i++) {
      panels[i].classList.remove('is-open');
      panels[i].classList.add('is-closing');
    }

    rootEl = null;
    activeSubEl = null;
    activeSubParentItem = null;

    closeTimer = setTimeout(function () {
      closeTimer = null;
      if (targetRoot.parentNode) {
        targetRoot.parentNode.removeChild(targetRoot);
      }
    }, 160);
  }

  function findTriggerAnchor(el) {
    if (!el || !el.closest) return el || null;
    return el.closest('button, [role="button"], [data-testid], .cmd-button, [class*="More"], [class*="Action"]') || el;
  }

  function isMatchingTrigger(el, x, y, anchor, pt) {
    if (anchor && el) {
      if (anchor === el || (anchor.contains && anchor.contains(el))) return true;
      if (findTriggerAnchor(el) === anchor) return true;
    }
    if (pt && typeof x === 'number' && typeof y === 'number') {
      var dx = x - pt.x;
      var dy = y - pt.y;
      if (Math.sqrt(dx * dx + dy * dy) <= 20) return true;
    }
    return false;
  }

  function openMenu(items, x, y) {
    if (!Array.isArray(items) || !items.length || !document.body) return;
    closeMenu(true);

    var container = document.createElement('div');
    container.id = 'md3e-ctx-root';
    container.className = 'md3e-ctx-root';

    var menu = buildMenuList(items, false);
    container.appendChild(menu);
    document.body.appendChild(container);
    rootEl = container;

    var vw = window.innerWidth || 1280;
    var vh = window.innerHeight || 720;
    var px = typeof x === 'number' && Number.isFinite(x) ? x : Math.round(vw / 2);
    var py = typeof y === 'number' && Number.isFinite(y) ? y : Math.round(vh / 2);
    activeTriggerAnchor = findTriggerAnchor(lastPointerTarget);
    activeTriggerPoint = { x: px, y: py };

    var rect = menu.getBoundingClientRect();
    var mw = menu.offsetWidth || rect.width;
    var mh = menu.offsetHeight || rect.height;
    var pad = 12;

    var ox = 'left';
    var left = px;
    if (px + mw + pad <= vw) {
      left = Math.max(pad, px);
      ox = 'left';
    } else {
      left = Math.max(pad, px - mw);
      ox = 'right';
    }

    var oy = 'top';
    var top = py + 4;
    if (py + mh + pad <= vh) {
      top = Math.max(pad, py + 4);
      oy = 'top';
    } else {
      var ceilingY = py >= vh - 104 ? Math.min(py - 8, vh - 98) : py - 4;
      top = Math.max(pad, ceilingY - mh);
      oy = 'bottom';
    }

    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
    menu.style.transformOrigin = ox + ' ' + oy;

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        if (rootEl === container) menu.classList.add('is-open');
      });
    } else {
      menu.classList.add('is-open');
    }
  }

  function hasPushMenuPrefix(items) {
    for (var i = 0; i < items.length; i++) {
      var mid = items[i] && items[i].menu_id ? String(items[i].menu_id) : '';
      if (mid.indexOf('push_') === 0) return true;
    }
    return false;
  }

  function hasActionSink() {
    var hasRedux = Boolean(MD3E.MotionEngine && typeof MD3E.MotionEngine.getReduxStore === 'function' && MD3E.MotionEngine.getReduxStore());
    return hasRedux || typeof window.__MD3E_ON_MENU_CLICK__ === 'function';
  }

  function hookChannelPopupMenu() {
    if (typeof window === 'undefined' || !window.channel || typeof window.channel.call !== 'function') {
      return false;
    }
    if (window.channel.__md3ePopupMenuHooked) return true;

    var origCall = window.channel.call;
    window.channel.__md3ePopupMenuHooked = true;
    window.channel.call = function (name, cb, args) {
      if (name === 'winhelper.popupMenu') {
        var list = Array.isArray(args) ? args : [];
        var payload = list[0];
        var appMode = list[1];
        var isMainMode = (appMode === undefined || appMode === null || appMode === 0 || appMode === '0');
        if (isMainMode && payload && typeof payload.content === 'string') {
          var items = parseMenuContent(payload.content);
          if (items.length > 0 && !hasPushMenuPrefix(items) && hasActionSink()) {
            var vw = window.innerWidth || 1280;
            var vh = window.innerHeight || 720;
            var x = hasPointerPos ? lastX : Math.round(vw / 2);
            var y = hasPointerPos ? lastY : Math.round(vh / 2);
            if (Date.now() < suppressedUntil && isMatchingTrigger(lastPointerTarget, x, y, suppressedTrigger, suppressedPoint)) {
              if (typeof cb === 'function') {
                try {
                  cb();
                } catch (e) {}
              }
              return;
            }
            openMenu(items, x, y);
            if (typeof cb === 'function') {
              try {
                cb();
              } catch (e) {}
            }
            return;
          }
        }
      }
      return origCall.apply(window.channel, arguments);
    };
    return true;
  }

  function bindGlobalListeners() {
    function recordPointer(ev) {
      if (ev && ev.target) lastPointerTarget = ev.target;
      if (typeof ev.clientX === 'number' && typeof ev.clientY === 'number') {
        lastX = ev.clientX;
        lastY = ev.clientY;
        hasPointerPos = true;
      }
    }

    document.addEventListener('mousedown', function (ev) {
      recordPointer(ev);
      if (rootEl && ev.target && !rootEl.contains(ev.target)) {
        if (ev.button === 0 && isMatchingTrigger(ev.target, ev.clientX, ev.clientY, activeTriggerAnchor, activeTriggerPoint)) {
          suppressedTrigger = activeTriggerAnchor;
          suppressedPoint = activeTriggerPoint;
          suppressedUntil = Date.now() + 450;
        }
        closeMenu();
      }
    }, true);

    document.addEventListener('click', function (ev) {
      if (ev.button !== 0 || Date.now() >= suppressedUntil) return;
      if (isMatchingTrigger(ev.target, ev.clientX, ev.clientY, suppressedTrigger, suppressedPoint)) {
        if (typeof ev.stopImmediatePropagation === 'function') ev.stopImmediatePropagation();
        ev.stopPropagation();
        ev.preventDefault();
        suppressedUntil = 0;
        suppressedTrigger = null;
        suppressedPoint = null;
      }
    }, true);

    document.addEventListener('contextmenu', function (ev) {
      recordPointer(ev);
    }, true);

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && rootEl) {
        closeMenu();
      }
    }, true);

    document.addEventListener('wheel', function (ev) {
      if (!rootEl || !ev.target || !ev.target.closest) return;
      if (!ev.target.closest('.md3e-ctx-menu, .md3e-ctx-submenu')) {
        closeMenu();
      }
    }, { passive: true, capture: true });

    window.addEventListener('blur', function () {
      if (rootEl) closeMenu(true);
    });

    window.addEventListener('resize', function () {
      if (rootEl) closeMenu(true);
    }, { passive: true });
  }

  function start() {
    if (started) return;
    started = true;
    bindGlobalListeners();
    if (!hookChannelPopupMenu()) {
      var attempts = 0;
      hookTimer = setInterval(function () {
        attempts++;
        if (hookChannelPopupMenu() || attempts >= 25) {
          clearInterval(hookTimer);
          hookTimer = null;
        }
      }, 400);
    }
  }

  return {
    start: start,
    openMenu: openMenu,
    closeMenu: closeMenu,
    isOpen: function () { return Boolean(rootEl); },
    parseMenuContent: parseMenuContent,
    executeMenuAction: executeMenuAction
  };
})();
