(function() {
	'use strict';

	var EN = {"查看 MaoFan 主题 GitHub 发布页":"View MaoFan GitHub releases","随机切换背景壁纸":"Random wallpaper rotation","深浅模式切换":"Toggle light/dark mode","深色模式":"Dark mode","显示密码":"Show password","点击换一张壁纸":"Click for another wallpaper","{{ entityencode(brand_title, true) }} · 猫点饭主题":"{{ entityencode(brand_title, true) }} · MaoFan Theme","自定义壁纸":"Custom wallpaper","浅色模式":"Light mode"," · 点击换一张":" · click for another","路由器管理登录":"Router admin login","隐藏密码":"Hide password","折叠侧边栏":"Collapse sidebar","主题与仪表盘设置":"Theme & dashboard settings","显示或隐藏密码":"Show or hide password","（跟随系统）":"(follow system)","（手动，点":"(manual, click","深色":"Dark","浅色":"Light","恢复跟随系统）":"follow system)","展开侧边栏":"Expand sidebar","退出":"Log out","主页":"Home","猫点饭主题":"MaoFan Theme","用户名":"Username","密码":"Password","菜单":"Menu"};
	function tr(s) {
		var lang = document.documentElement.lang || navigator.language || '';
		if (!/^en([-_]|$)/i.test(lang)) return s;
		return EN[s] != null ? EN[s] : s;
	}
	function applyNavI18n() {
		var lang = document.documentElement.lang || navigator.language || '';
		if (!/^en([-_]|$)/i.test(lang)) return;
		// Translate individual text nodes so nav buttons with icons (e.g. Home)
		// are covered as well as plain-text labels.
		if (document.createTreeWalker) {
			var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
			var t;
			while ((t = w.nextNode())) {
				var k = t.nodeValue.trim();
				if (k && EN[k] && EN[k] !== k)
					t.nodeValue = t.nodeValue.replace(k, EN[k]);
			}
		}
		document.querySelectorAll('[placeholder],[title],[aria-label]').forEach(function(n) {
			['placeholder', 'title', 'aria-label'].forEach(function(a) {
				var v = n.getAttribute(a);
				if (v && EN[v.trim()]) n.setAttribute(a, EN[v.trim()]);
			});
		});
	}

	// Clear stale LuCI sessionStorage menu cache when theme version changes
	var THEME_VER = '1.3.20';
	try {
		if (localStorage.getItem('maofan-menu-ver') !== THEME_VER) {
			sessionStorage.removeItem('luci-session-store');
			localStorage.setItem('maofan-menu-ver', THEME_VER);
		}
	} catch (e) {}

	var root = document.documentElement;
	var modeWrap = document.getElementById('mf-theme-toggle');
	var collapseBtn = document.getElementById('mf-sidebar-toggle');
	var settingsTrigger = document.getElementById('mf-settings-trigger');
	var nav = document.getElementById('topmenu');
	var mobile = document.getElementById('mf-menu-toggle');
	var sysDarkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

	function getSysDark() {
		if (!window.matchMedia)
			return false;
		try {
			return !!window.matchMedia('(prefers-color-scheme: dark)').matches;
		} catch (e) {
			return !!(sysDarkQuery && sysDarkQuery.matches);
		}
	}

	function normalizeMode(m) {
		return (m === 'light' || m === 'dark') ? m : 'auto';
	}

	var curMode = 'auto';
	try {
		curMode = normalizeMode(localStorage.getItem('maofan-mode'));
	} catch (e) {}

	function applyMode(mode) {
		curMode = normalizeMode(mode);
		var isDark = curMode === 'dark' ? true : (curMode === 'light' ? false : getSysDark());
		root.setAttribute('data-darkmode', String(isDark));
		root.setAttribute('data-theme-mode', curMode);
		if (!modeWrap)
			return;
		var lightBtn = modeWrap.querySelector('[data-mode="light"]');
		var darkBtn = modeWrap.querySelector('[data-mode="dark"]');
		if (lightBtn && darkBtn) {
			lightBtn.classList.toggle('is-active', !isDark);
			darkBtn.classList.toggle('is-active', isDark);
			lightBtn.setAttribute('aria-pressed', String(!isDark));
			darkBtn.setAttribute('aria-pressed', String(isDark));
		}
		var sysIsDark = getSysDark();
		if (curMode === 'auto') {
			modeWrap.title = (isDark ? tr('深色模式') : tr('浅色模式')) + tr('（跟随系统）');
		} else {
			modeWrap.title = (isDark ? tr('深色模式') : tr('浅色模式')) + tr('（手动，点') + (sysIsDark ? tr('深色') : tr('浅色')) + tr('恢复跟随系统）');
		}
	}

	applyMode(curMode);

	if (sysDarkQuery) {
		var onSysChange = function() {
			if (curMode === 'auto')
				applyMode('auto');
		};
		if (sysDarkQuery.addEventListener)
			sysDarkQuery.addEventListener('change', onSysChange);
		else if (sysDarkQuery.addListener)
			sysDarkQuery.addListener(onSysChange);
		// Safari / older macOS may skip matchMedia change while a tab is suspended (#53)
		document.addEventListener('visibilitychange', function() {
			if (!document.hidden)
				onSysChange();
		});
		window.addEventListener('focus', onSysChange);
	}

	function isTopNav() {
		return root.getAttribute('data-nav') === 'top' && window.innerWidth > 800;
	}

	function isCollapsed() {
		return !isTopNav() && root.getAttribute('data-sidebar') === 'collapsed';
	}

	function applySidebar(collapsed) {
		if (collapsed)
			root.setAttribute('data-sidebar', 'collapsed');
		else
			root.removeAttribute('data-sidebar');
		if (collapseBtn) {
			collapseBtn.setAttribute('aria-expanded', String(!collapsed));
			collapseBtn.title = collapsed ? tr('展开侧边栏') : tr('折叠侧边栏');
			collapseBtn.setAttribute('aria-label', collapseBtn.title);
		}
	}

	var initCollapsed = false;
	try {
		initCollapsed = localStorage.getItem('maofan-sidebar') === 'collapsed';
	} catch (e) {}
	applySidebar(initCollapsed);

	if (collapseBtn) {
		collapseBtn.addEventListener('click', function() {
			var next = !isCollapsed();
			applySidebar(next);
			try {
				localStorage.setItem('maofan-sidebar', next ? 'collapsed' : 'expanded');
			} catch (e) {}
		});
	}

	if (settingsTrigger) {
		settingsTrigger.addEventListener('click', function() {
			var ev;
			try {
				ev = new CustomEvent('maofan-open-settings', { cancelable: true });
			} catch (e) {
				ev = document.createEvent('Event');
				ev.initEvent('maofan-open-settings', true, true);
			}
			var handled = !window.dispatchEvent(ev);
			if (!handled) {
				var homeUrl = settingsTrigger.getAttribute('data-home-url') || '/cgi-bin/luci/admin/dashboard';
				window.location.href = homeUrl + '#settings';
			}
		});
	}

	if (modeWrap) {
		modeWrap.addEventListener('click', function(ev) {
			var wantDark;
			if (isCollapsed() && window.innerWidth > 800) {
				wantDark = root.getAttribute('data-darkmode') !== 'true';
			} else {
				var btn = ev.target.closest('[data-mode]');
				wantDark = btn
					? btn.getAttribute('data-mode') === 'dark'
					: root.getAttribute('data-darkmode') !== 'true';
			}
			// Smart auto-follow: choosing the opposite of system overrides manually;
			// switching back to match the system automatically restores system-following.
			var sysIsDark = getSysDark();
			var nextMode = (wantDark === sysIsDark) ? 'auto' : (wantDark ? 'dark' : 'light');
			applyMode(nextMode);
			try {
				if (nextMode === 'auto')
					localStorage.removeItem('maofan-mode');
				else
					localStorage.setItem('maofan-mode', nextMode);
			} catch (e) {}
		});
	}

	if (!nav)
		return;

	var icons = {
		home: 'M3 10l9-7 9 7M5 9v12h14V9M9 21v-7h6v7',
		status: 'M3 12h4l3-7 4 14 3-7h4',
		system: 'M5 4h14v5H5zM5 15h14v5H5zM8 6.5h.1M8 17.5h.1',
		services: 'M12 3l3 5 6 1-4 5 1 7-6-3-6 3 1-7-4-5 6-1z',
		network: 'M9 3h6v6H9zM3 15h6v6H3zM15 15h6v6h-6zM12 9v3M6 15v-3h12v3',
		onu: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M6 6a9 9 0 0 0 0 12M18 6a9 9 0 0 1 0 12',
		nas: 'M4 3h16v18H4zM4 9h16M4 15h16M8 6h.1M8 12h.1M8 18h.1',
		vpn: 'M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM9 12l2 2 4-4',
		store: 'M3 8h18l-2 5H5zM5 13v8h14v-8M7 3h10l4 5',
		logout: 'M9 4H4v16h5M10 12h11M17 8l4 4-4 4',
		generic: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z'
	};

	function direct(li, tag) {
		return Array.from(li.children).find(function(n) { return n.tagName === tag; });
	}

	function createIcon(path) {
		var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
		svg.setAttribute('viewBox', '0 0 24 24');
		svg.setAttribute('aria-hidden', 'true');
		svg.setAttribute('class', 'mf-nav-icon');
		var p = document.createElementNS(svg.namespaceURI, 'path');
		p.setAttribute('d', path);
		svg.appendChild(p);
		return svg;
	}

	function identify(a, label) {
		var href = a.getAttribute('href') || '';
		label = (label != null ? label : a.textContent).trim();
		if (label === tr('退出') || label === 'Log out' || /logout/.test(href))
			return 'logout';
		if (/maofan|dashboard/.test(href))
			return 'home';
		var keys = ['status', 'system', 'services', 'network', 'onu', 'nas', 'vpn', 'store'];
		var byHref = keys.find(function(k) {
			return href.indexOf('/' + k) !== -1;
		});
		if (byHref)
			return byHref;
		// Top-level branch entries usually use href="#" — resolve via the first
		// submenu link so the icon works in both Chinese and English UI.
		var li = a.closest ? a.closest('li') : a.parentElement;
		if (li) {
			var sub = li.querySelector('ul a[href]');
			if (sub) {
				var shref = sub.getAttribute('href') || '';
				var bySub = keys.find(function(k) {
					return shref.indexOf('/' + k) !== -1;
				});
				if (bySub)
					return bySub;
			}
		}
		return ({
			状态: 'status', Status: 'status',
			系统: 'system', System: 'system',
			服务: 'services', Services: 'services',
			网络: 'network', Network: 'network',
			ONU: 'onu', Onu: 'onu', onu: 'onu',
			NAS: 'nas',
			VPN: 'vpn',
			iStore: 'store'
		}[label]) || 'generic';
	}

	function identifyLabel(a, label) {
		return ({
			总览: 'home',
			主页: 'home',
			Home: 'home',
			状态: 'status',
			Status: 'status',
			系统: 'system',
			System: 'system',
			ONU: 'onu',
			Onu: 'onu',
			onu: 'onu',
			服务: 'services',
			Services: 'services',
			网络: 'network',
			Network: 'network',
			NAS: 'nas',
			VPN: 'vpn',
			iStore: 'store',
			退出: 'logout',
			'Log out': 'logout',
			Logout: 'logout'
		}[label]) || identify(a, label);
	}

	function decorate() {
		Array.from(nav.querySelectorAll('li')).forEach(function(li, index) {
			var a = direct(li, 'A');
			var list = direct(li, 'UL');
			if (!a || a.dataset.mfNav)
				return;
			a.dataset.mfNav = '1';
			var label = a.textContent.replace(/&darr;|↓/g, '').trim();
			var isEn = /^en([-_]|$)/i.test(document.documentElement.lang || navigator.language || '');
			var shown = (isEn && EN[label] != null) ? EN[label] : label;
			a.textContent = '';
			if (li.parentElement === nav) {
				a.appendChild(createIcon(icons[identifyLabel(a, label)] || icons.generic));
				if (shown)
					a.setAttribute('title', shown);
			}
			var text = document.createElement('span');
			text.className = 'mf-nav-label';
			text.textContent = shown;
			a.appendChild(text);
			if (list) {
				li.classList.add('mf-branch');
				list.id = list.id || ('mf-submenu-' + index);
				a.setAttribute('role', 'button');
				a.setAttribute('aria-controls', list.id);
				var arrow = document.createElement('span');
				arrow.className = 'mf-nav-chevron';
				arrow.textContent = '›';
				arrow.setAttribute('aria-hidden', 'true');
				a.appendChild(arrow);
				var current = Array.from(list.querySelectorAll('a[href]')).some(function(child) {
					try {
						return new URL(child.href).pathname === location.pathname;
					} catch (e) {
						return false;
					}
				});
				li.classList.toggle('mf-current-branch', current);
				var autoOpen = current && !isTopNav();
				li.classList.toggle('mf-open', autoOpen);
				a.setAttribute('aria-expanded', String(autoOpen));
			} else {
				try {
					var targetPath = new URL(a.href).pathname.replace(/\/+$/, '');
					var curPath = location.pathname.replace(/\/+$/, '');
					var isHomeRoot = /\/dashboard$/.test(targetPath) && (curPath === '' || /\/cgi-bin\/luci(\/admin)?$/.test(curPath));
					if (targetPath === curPath || isHomeRoot) {
						li.classList.add('mf-current');
						a.setAttribute('aria-current', 'page');
					}
				} catch (e) {}
			}
		});
	}

	nav.addEventListener('click', function(event) {
		var a = event.target.closest('a');
		if (!a || !nav.contains(a))
			return;
		var li = a.parentElement;
		if (!li.classList.contains('mf-branch'))
			return;
		event.preventDefault();
		event.stopImmediatePropagation();
		if (isCollapsed() && window.innerWidth > 800) {
			applySidebar(false);
			try { localStorage.setItem('maofan-sidebar', 'expanded'); } catch (e) {}
			Array.from(li.parentElement.children).forEach(function(sibling) {
				if (sibling !== li) {
					sibling.classList.remove('mf-open');
					var link = direct(sibling, 'A');
					if (link && sibling.classList.contains('mf-branch'))
						link.setAttribute('aria-expanded', 'false');
				}
			});
			li.classList.add('mf-open');
			a.setAttribute('aria-expanded', 'true');
			return;
		}
		var open = !li.classList.contains('mf-open');
		Array.from(li.parentElement.children).forEach(function(sibling) {
			if (sibling !== li) {
				sibling.classList.remove('mf-open');
				var link = direct(sibling, 'A');
				if (link && sibling.classList.contains('mf-branch'))
					link.setAttribute('aria-expanded', 'false');
			}
		});
		li.classList.toggle('mf-open', open);
		a.setAttribute('aria-expanded', String(open));
	}, true);

	// Close open top-nav dropdown menus when clicking outside the nav bar
	document.addEventListener('click', function(event) {
		if (!isTopNav() || nav.contains(event.target))
			return;
		Array.from(nav.querySelectorAll('li.mf-branch.mf-open')).forEach(function(branch) {
			branch.classList.remove('mf-open');
			var link = direct(branch, 'A');
			if (link)
				link.setAttribute('aria-expanded', 'false');
		});
	});

	nav.addEventListener('keydown', function(event) {
		if (event.key === ' ' && event.target.getAttribute('role') === 'button') {
			event.preventDefault();
			event.target.click();
		}
		if (event.key === 'Escape') {
			var li = event.target.closest('.mf-branch');
			if (li) {
				li.classList.remove('mf-open');
				var trigger = direct(li, 'A');
				if (trigger) {
					trigger.setAttribute('aria-expanded', 'false');
					trigger.focus();
				}
			}
		}
	});

	if (mobile) {
		mobile.onclick = function() {
			var open = nav.classList.toggle('mf-mobile-open');
			mobile.setAttribute('aria-expanded', String(open));
		};
	}

	decorate();
	new MutationObserver(decorate).observe(nav, { childList: true, subtree: true });

	// Apply English labels to static template/nav text
	if (document.readyState !== "loading") applyNavI18n();
	else document.addEventListener("DOMContentLoaded", applyNavI18n);
	// LuCI renders its menu asynchronously; retry after the menu settles.
	setTimeout(applyNavI18n, 250);
	setTimeout(applyNavI18n, 900);

	// Status -> Logs on mobile: LuCI renders the whole log inside a huge
	// <textarea wrap="off"> (unusable on phones). Replace its presentation with
	// a wrapped, entry-by-entry list, rebuild the inline filter controls into
	// tidy rows, add a draggable scroll rail, and make the page's Scroll to
	// head / tail buttons scroll the inner list. The original textarea stays in
	// the DOM (hidden) so LuCI polling and filters continue to update its value.
	(function enhanceStatusLog() {
		var page = document.body ? document.body.getAttribute('data-page') : '';
		if (!/^admin-status-logs-(syslog|dmesg)$/.test(page || ''))
			return;
		if (!window.matchMedia || !window.matchMedia('(max-width: 640px)').matches)
			return;
		var last = null, view = null, wrap = null, rail = null, thumb = null, ta = null;

		function escLog(s) {
			return String(s).replace(/[&<>"]/g, function(c) {
				return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
			});
		}
		function renderLog(text) {
			var html = [];
			var lines = text.split('\n');
			for (var i = 0; i < lines.length; i++) {
				var line = lines[i];
				if (!line)
					continue;
				var meta = '', msg = line, lvl = '', cls = '';
				var m = line.match(/^\[([^\]]+)\]\s+([A-Za-z0-9_.-]+):\s?([\s\S]*)$/);
				if (m) {
					meta = escLog(m[1]);
					lvl = m[2];
					msg = m[3];
				} else {
					m = line.match(/^\[\s*(\d+\.\d+)\]\s?([\s\S]*)$/);
					if (m) {
						meta = '+' + escLog(m[1]) + 's';
						lvl = 'kernel';
						msg = m[2];
					}
				}
				if (lvl) {
					var sev = lvl.split('.').pop();
					if (/^(err|crit|emerg|alert)$/.test(sev))
						cls = ' is-err';
					else if (sev === 'warn')
						cls = ' is-warn';
				}
				html.push('<div class="mf-log-entry">' +
					((meta || lvl) ? '<div class="mf-log-meta">' +
						(meta ? '<span>' + meta + '</span>' : '') +
						(lvl ? '<span class="mf-log-lvl' + cls + '">' + escLog(lvl) + '</span>' : '') +
						'</div>' : '') +
					'<div class="mf-log-msg">' + escLog(msg) + '</div></div>');
			}
			view.innerHTML = html.join('');
		}
		function updateThumb() {
			if (!view || !rail || !thumb)
				return;
			var ch = view.clientHeight, sh = view.scrollHeight, rh = rail.clientHeight;
			if (sh <= ch + 1 || rh <= 0) {
				rail.style.display = 'none';
				return;
			}
			rail.style.display = 'block';
			var th = Math.max(28, Math.round(rh * ch / sh));
			var maxTop = Math.max(1, rh - th);
			var maxScroll = Math.max(1, sh - ch);
			var top = (view.scrollTop / maxScroll) * maxTop;
			thumb.style.display = 'block';
			thumb.style.height = th + 'px';
			thumb.style.transform = 'translateY(' + Math.max(0, Math.min(maxTop, top)) + 'px)';
		}
		function buildView() {
			view = document.createElement('div');
			view.id = 'mf-log-view';
			view.className = 'mf-log-view';
			view.setAttribute('role', 'log');
			view.setAttribute('tabindex', '0');
			rail = document.createElement('div');
			rail.id = 'mf-log-rail';
			rail.className = 'mf-log-rail';
			rail.setAttribute('aria-hidden', 'true');
			thumb = document.createElement('div');
			thumb.className = 'mf-log-thumb';
			rail.appendChild(thumb);
			wrap = document.createElement('div');
			wrap.id = 'mf-log-wrap';
			wrap.className = 'mf-log-wrap';
			wrap.appendChild(view);
			wrap.appendChild(rail);
			view.addEventListener('scroll', updateThumb, { passive: true });
			window.addEventListener('resize', updateThumb);
			var dragging = false, dragStartY = 0, dragStartTop = 0;
			rail.addEventListener('pointerdown', function(ev) {
				if (view.scrollHeight <= view.clientHeight + 1)
					return;
				ev.preventDefault();
				ev.stopPropagation();
				var ch = view.clientHeight, sh = view.scrollHeight, rh = rail.clientHeight;
				var th = thumb.offsetHeight || 28;
				var maxTop = Math.max(1, rh - th);
				var rect = rail.getBoundingClientRect();
				var thumbRect = thumb.getBoundingClientRect();
				if (ev.clientY < thumbRect.top || ev.clientY > thumbRect.bottom) {
					var ty = Math.max(0, Math.min(maxTop, ev.clientY - rect.top - th / 2));
					view.scrollTop = (ty / maxTop) * Math.max(0, sh - ch);
					updateThumb();
				}
				dragging = true;
				dragStartY = ev.clientY;
				dragStartTop = view.scrollTop;
				rail.classList.add('is-dragging');
				if (rail.setPointerCapture) {
					try { rail.setPointerCapture(ev.pointerId); } catch (e) {}
				}
			});
			rail.addEventListener('pointermove', function(ev) {
				if (!dragging)
					return;
				ev.preventDefault();
				var ch = view.clientHeight, sh = view.scrollHeight, rh = rail.clientHeight;
				var th = thumb.offsetHeight || 28;
				var maxTop = rh - th;
				if (maxTop <= 0)
					return;
				var maxScroll = Math.max(0, sh - ch);
				var target = dragStartTop + ((ev.clientY - dragStartY) / maxTop) * maxScroll;
				view.scrollTop = Math.max(0, Math.min(maxScroll, target));
				updateThumb();
			});
			function endDrag(ev) {
				if (!dragging)
					return;
				dragging = false;
				rail.classList.remove('is-dragging');
				if (rail.releasePointerCapture) {
					try { rail.releasePointerCapture(ev.pointerId); } catch (e) {}
				}
			}
			rail.addEventListener('pointerup', endDrag);
			rail.addEventListener('pointercancel', endDrag);
		}
		function wrapFilterRows(container, groups) {
			container.classList.add('mf-log-filters');
			groups.forEach(function(group) {
				var row = document.createElement('div');
				row.className = 'mf-log-filter-row';
				group.forEach(function(el) { row.appendChild(el); });
				container.appendChild(row);
			});
		}
		function setupFilters() {
			var fac = document.getElementById('logFacilitySelect');
			if (fac && fac.parentElement && !fac.closest('.mf-log-filters')) {
				var d = fac.parentElement, rows = [], cur = [];
				Array.prototype.forEach.call(d.children, function(el) {
					cur.push(el);
					if (el.tagName === 'SELECT') { rows.push(cur); cur = []; }
				});
				if (cur.length)
					rows.push(cur);
				wrapFilterRows(d, rows);
			}
			var txt = document.getElementById('logTextFilter');
			if (txt && txt.parentElement && !txt.closest('.mf-log-filters')) {
				var d2 = txt.parentElement;
				var kids = Array.prototype.slice.call(d2.children);
				var idx = kids.indexOf(txt);
				var rows2 = [];
				if (idx >= 0) {
					rows2.push(kids.slice(0, idx + 1));
					if (idx + 1 < kids.length)
						rows2.push(kids.slice(idx + 1));
				} else {
					rows2.push(kids);
				}
				wrapFilterRows(d2, rows2);
			}
		}
		function syncLog() {
			ta = document.getElementById('syslog');
			if (!ta)
				return;
			setupFilters();
			if (!wrap || !wrap.isConnected) {
				buildView();
				ta.parentNode.insertBefore(wrap, ta);
				ta.classList.add('mf-log-source');
				last = null;
			}
			if (!ta.value) {
				if (last) {
					last = '';
					view.innerHTML = '';
					updateThumb();
				}
				return;
			}
			if (ta.value === last) {
				updateThumb();
				return;
			}
			var firstRender = (last === null);
			var atBottom = (view.scrollHeight - view.scrollTop - view.clientHeight) < 24;
			var keep = view.scrollTop;
			last = ta.value;
			renderLog(last);
			if (firstRender)
				view.scrollTop = 0;
			else
				view.scrollTop = atBottom ? view.scrollHeight : keep;
			updateThumb();
			setTimeout(updateThumb, 0);
		}
		document.addEventListener('click', function(event) {
			var btn = event.target && event.target.closest && event.target.closest('#scrollDownButton, #scrollUpButton');
			if (!btn)
				return;
			var box = document.getElementById('mf-log-view');
			if (!box)
				return;
			event.preventDefault();
			event.stopImmediatePropagation();
			box.scrollTop = (btn.id === 'scrollDownButton') ? box.scrollHeight : 0;
			setTimeout(updateThumb, 0);
			if (btn.blur)
				btn.blur();
		}, true);
		syncLog();
		setInterval(syncLog, 700);
	})();
})();
