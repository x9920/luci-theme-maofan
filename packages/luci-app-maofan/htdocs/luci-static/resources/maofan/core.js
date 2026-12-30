'use strict';
'require baseclass';

function public4(ip) {
	if (typeof ip !== 'string' || !/^\d+\.\d+\.\d+\.\d+$/.test(ip))
		return false;
	var a = ip.split('.').map(Number);
	if (a.some(function(n) { return n > 255; }))
		return false;
	var n = ((a[0] * 16777216) + (a[1] * 65536) + (a[2] * 256) + a[3]) >>> 0;
	var reserved = [
		[0, 8],
		[0x0a000000, 8],
		[0x64400000, 10],
		[0x7f000000, 8],
		[0xa9fe0000, 16],
		[0xac100000, 12],
		[0xc0000000, 24],
		[0xc0000200, 24],
		[0xc0586300, 24],
		[0xc0a80000, 16],
		[0xc6120000, 15],
		[0xc6336400, 24],
		[0xcb007100, 24],
		[0xe0000000, 3]
	];
	return !reserved.some(function(r) {
		return (n >>> (32 - r[1])) === (r[0] >>> (32 - r[1]));
	});
}

function ipStatus(wan, nat, now) {
	var name = wan && wan.role === 'lan' ? 'LAN' : (wan && wan.cellular ? 'CPE' : 'WAN');
	if (!wan || !wan.up || !wan.ip)
		return { kind: 'muted', text: name + ' IPv4 未连接' };
	if (!nat || !nat.public_ip)
		return { kind: 'muted', text: '尚未检测公网 IPv4' };
	if (nat.wan_ip !== wan.ip || nat.device !== wan.device || now - nat.time > 86400)
		return { kind: 'muted', text: '检测结果已过期，请重新检测' };
	if (wan.ip === nat.public_ip && public4(wan.ip))
		return { kind: 'ok', text: '拥有公网 IPv4' };
	if (wan.ip !== nat.public_ip && public4(nat.public_ip))
		return { kind: 'warn', text: '上游可能还有一层 NAT' };
	return { kind: 'muted', text: '公网 IPv4 结果无法确认' };
}

// A bypass router (旁路由) has no WAN link; the LAN interface carries the
// uplink instead. Keep every uplink-labelled string in one place so the
// dashboard can follow the effective uplink role. Cellular uplinks (CPE /
// wwan / cpe_4) are labelled "CPE" instead of the wired "WAN".
function uplink(wan, rateDevice) {
	var w = wan || {};
	var role = w.role === 'lan' ? 'lan' : 'wan';
	var bypass = role === 'lan' && !!w.bypass;
	var cellular = role === 'wan' && !!w.cellular;
	var name = role === 'lan' ? 'LAN' : (cellular ? 'CPE' : 'WAN');
	var rateLabel = rateDevice ? ('网口 ' + rateDevice + ' ') : (name + ' 实际');
	var up = !!w.up;
	return {
		role: role,
		bypass: bypass,
		cellular: cellular,
		up: up,
		name: name,
		status: up
			? (bypass ? '旁路由 · 已联网' : (role === 'lan' ? 'LAN 已连接' : '网络正常'))
			: (role === 'lan' ? 'LAN 未连接' : (name + ' 未连接')),
		rxNote: rateLabel + '接收速率',
		txNote: rateLabel + '发送速率',
		ipLabel: name + ' IPv4',
		proto: bypass ? '旁路由' : (role === 'lan' ? 'LAN 接入' : null),
		natTitle: bypass ? '上游 NAT' : 'NAT 类型',
		natNote: bypass ? '上游' : (cellular ? 'CPE' : 'WAN 口')
	};
}

function wanRateKey(s) {
	if (!s || (!s.wan && !Array.isArray(s.wans)))
		return null;
	if (s.wan && s.wan.rate_device)
		return 'device:' + s.wan.rate_device;
	if (Array.isArray(s.wans) && s.wans.length > 1)
		return 'wans:' + s.wans.map(function(w) { return w.name + ':' + (w.up ? w.device : ''); }).join(',');
	return s.wan && s.wan.device != null ? ('wan:' + s.wan.device) : null;
}

function delta(now, before, seconds, maxWindow) {
	var limit = maxWindow == null ? 35 : maxWindow;
	if (!Number.isFinite(now) || !Number.isFinite(before) || seconds <= 0 || seconds > limit || now < before)
		return null;
	return (now - before) / seconds;
}

function cpu(now, before) {
	if (!now || !before || now.length !== before.length)
		return null;
	var d = now.map(function(v, i) { return v - before[i]; });
	if (d.some(function(v) { return v < 0; }))
		return null;
	var total = d.slice(0, 8).reduce(function(a, b) { return a + b; }, 0);
	return total > 0 ? 100 * (1 - (d[3] + (d[4] || 0)) / total) : null;
}

function normalizeSample(pt) {
	if (Array.isArray(pt) && pt.length >= 3) {
		var t = Number(pt[0]);
		var rx = pt[1] == null ? null : Number(pt[1]);
		var tx = pt[2] == null ? null : Number(pt[2]);
		if (!Number.isFinite(t))
			return null;
		return {
			time: t,
			rx: Number.isFinite(rx) ? rx : null,
			tx: Number.isFinite(tx) ? tx : null
		};
	}
	if (pt && typeof pt === 'object' && Number.isFinite(Number(pt.time))) {
		return {
			time: Number(pt.time),
			rx: pt.rx == null || !Number.isFinite(Number(pt.rx)) ? null : Number(pt.rx),
			tx: pt.tx == null || !Number.isFinite(Number(pt.tx)) ? null : Number(pt.tx)
		};
	}
	return null;
}

function mergeHistory(existing, incoming, now, maxAge) {
	var age = maxAge == null ? 900 : maxAge;
	var cutoff = now - age;
	var byTime = Object.create(null);

	(existing || []).forEach(function(item) {
		var s = normalizeSample(item);
		if (s && s.time >= cutoff && s.time <= now + 10)
			byTime[s.time] = s;
	});

	(incoming || []).forEach(function(item) {
		var s = normalizeSample(item);
		if (s && s.time >= cutoff && s.time <= now + 10)
			byTime[s.time] = s;
	});

	return Object.keys(byTime)
		.map(Number)
		.sort(function(a, b) { return a - b; })
		.map(function(k) { return byTime[k]; });
}

function rateParts(v) {
	if (v == null || !Number.isFinite(v))
		return { num: '—', unit: '' };
	var n = v * 8;
	if (n >= 1e9)
		return { num: (n / 1e9).toFixed(2), unit: 'Gbps' };
	if (n >= 1e6)
		return { num: (n / 1e6).toFixed(1), unit: 'Mbps' };
	if (n >= 1e3)
		return { num: (n / 1e3).toFixed(0), unit: 'Kbps' };
	return { num: n.toFixed(0), unit: 'bps' };
}

function rate(v) {
	var p = rateParts(v);
	return p.unit ? (p.num + ' ' + p.unit) : p.num;
}

function bytes(v) {
	if (v == null || !Number.isFinite(v))
		return '—';
	if (v >= 1073741824)
		return (v / 1073741824).toFixed(1) + ' GB';
	if (v >= 1048576)
		return (v / 1048576).toFixed(1) + ' MB';
	return (v / 1024).toFixed(0) + ' KB';
}

function parseVersion(v) {
	if (typeof v !== 'string')
		return null;
	var m = v.trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-r?(\d+))?/i);
	if (!m)
		return null;
	return [
		Number(m[1] || 0),
		Number(m[2] || 0),
		Number(m[3] || 0),
		Number(m[4] || 0)
	];
}

function compareVersion(a, b) {
	var pa = parseVersion(a);
	var pb = parseVersion(b);
	if (!pa || !pb)
		return 0;
	for (var i = 0; i < 4; i++) {
		if (pa[i] !== pb[i])
			return pa[i] > pb[i] ? 1 : -1;
	}
	return 0;
}

function summarizeWans(wans, fallbackWan) {
	var list = Array.isArray(wans) && wans.length
		? wans
		: (fallbackWan ? [fallbackWan] : []);
	var online = 0;
	var offlineNames = [];
	var primary = null;
	list.forEach(function(w) {
		if (!w)
			return;
		if (w.up) {
			online++;
			if (!primary)
				primary = w;
		} else {
			offlineNames.push(w.label || w.name || 'WAN');
		}
	});
	if (!primary && list.length)
		primary = list[0];
	var total = list.length;
	var state = 'down';
	if (online > 0)
		state = (total > 1 && online < total) ? 'partial' : 'ok';
	return {
		list: list,
		total: total,
		online: online,
		offlineNames: offlineNames,
		state: state,
		primary: primary
	};
}

function pickActiveWan(wans, selectedName, fallbackWan) {
	var list = Array.isArray(wans) && wans.length
		? wans
		: (fallbackWan ? [fallbackWan] : []);
	if (!list.length)
		return fallbackWan || null;
	if (selectedName) {
		for (var i = 0; i < list.length; i++) {
			if (list[i] && list[i].name === selectedName)
				return list[i];
		}
	}
	for (var j = 0; j < list.length; j++) {
		if (list[j] && list[j].up)
			return list[j];
	}
	return list[0];
}

// English UI dictionary for the MaoFan dashboard (hardcoded Chinese strings).
var EN_DICT = {" (空间不足)":" (insufficient space)"," IPv4 未连接":" IPv4 disconnected"," Mbps · 物理协商":" Mbps · negotiated"," TCP 拥塞控制算法":" TCP congestion control"," · 信号 ":" · signal "," · 内核未开启字节统计，按连接数展示":" · kernel byte accounting disabled, showing connection count"," · 剩余 ":" · remaining "," · 单击高亮 / 再点看详情":" · click to highlight / click again for details"," · 可用 ":" · available "," · 已含内网":" · LAN included"," · 总计 ":" · total "," · 折叠 ":" · collapse "," · 收光 ":" · RX "," · 正在采集首轮速率…":" · collecting initial rate..."," · 点击换一张":" · click for another"," · 等待关闭 ":" · closing "," 个":""," 个目标":" targets"," 分钟":" min"," 分钟上下行流量曲线":"-min up/down traffic chart"," 分钟前":" min ago"," 分钟前 · ":" min ago · "," 加速":" acceleration"," 台":""," 台 ›":" ›"," 台在线客户端":" online clients"," 台活跃终端（共 ":" active clients (of "," 台终端":" clients"," 台终端 → ":" clients → "," 台设备":" devices"," 台）":")"," 天":" days"," 天 ":"d "," 天前 · ":" days ago · "," 实际发送速率":" actual TX rate"," 实际接收速率":" actual RX rate"," 小时":" hr"," 小时 ":"h "," 小时前":" hr ago"," 小时前 · ":" hr ago · "," 条":""," 条 (TCP ":" (TCP "," 条匹配连接":" matching connections"," 条自定义设备记录":" custom device entries"," 条连接":" connections"," 条连接）":" connections)"," 条，显示前 ":", showing first "," 核":" cores"," 的 ICMP 往返延迟":" ICMP round-trip latency"," 离线":" offline"," 离线）":" offline)"," 秒自动刷新":"s auto-refresh"," 默认":" default",") 下的设备":") devices",") 的 ":") ","/24 网段":"/24 subnet","0 台":"0 devices","0 台已发现设备":"0 discovered devices","1 分钟":"1 min","10 分钟":"10 min","15 分钟":"15 min","30 分钟":"30 min","5 分钟":"5 min","7 天":"7 days","7 天上传":"7-day upload","7 天下载":"7-day download","7 天共 ":"7-day total ","7 天总计":"7-day total","CPU 传感器温度（健康区间 < 62℃）":"CPU sensor temperature (healthy < 62°C)","CPU 核心":"CPU cores","DHCP 剩余 ":"DHCP remaining ","DHCP 动态":"DHCP dynamic","DHCP 动态分配":"DHCP dynamic","DHCP 状态":"DHCP status","DHCP 设置 ›":"DHCP settings ›","DHCP 静态绑定":"DHCP static lease","DNS 服务器":"DNS servers","DNS 服务器地址":"DNS server address","FlowCone eBPF 全锥形 NAT 已开启":"FlowCone eBPF full-cone NAT enabled","GitHub 项目主页":"GitHub project page","ICMP / 其他":"ICMP / Other","IP:端口":"IP:Port","IPv6 地址":"IPv6 address","JSON 缺少 devices 或 settings 字段":"JSON is missing devices or settings field","LAN 已连接":"LAN connected","LAN 接入":"LAN access","LAN 未连接":"LAN disconnected","MaoFan 主题与仪表盘设置":"MaoFan theme & dashboard settings","NAT 类型":"NAT type","NAT1 · 全锥形":"NAT1 · Full cone","NAT2 · 受限锥形":"NAT2 · Restricted cone","NAT3 · 端口受限":"NAT3 · Port restricted","NAT4 · 对称形":"NAT4 · Symmetric","PON 光模块传感器温度（健康区间 < 65℃）":"PON optical module temperature (healthy < 65°C)","PPPoE 拨号":"PPPoE dial-up","SFE 加速":"SFE accel.","SFE 快速转发":"SFE fast forwarding","TCP 连接":"TCP connections","UDP 连接":"UDP connections","USB 设备":"USB devices","WAN 口":"WAN port","WAN 均未连接":"All WAN disconnected","WAN 实际发送速率":"WAN actual TX rate","WAN 实际接收速率":"WAN actual RX rate","WAN 未连接":"WAN disconnected","WAN 部分在线（":"Some WAN online (","Wi-Fi 射频":"Wi-Fi radio","Wi-Fi 接入":"Wi-Fi access","Wi-Fi（无线 AP / Mesh）":"Wi-Fi (AP / Mesh)","lan（强制旁路由模式）":"lan (force bypass mode)","{{ entityencode(brand_title, true) }} · 猫点饭主题":"{{ entityencode(brand_title, true) }} · MaoFan Theme","↑ 当前上传":"↑ Current upload","↓ 当前下载":"↓ Current download","● 休眠待机":"● Standby","● 已离线":"● Offline","● 活跃在线":"● Online","。请重新打开设置查看已恢复的值":". Reopen settings to see the restored values","「指定网关」插件当前处于全局停用状态，保存前请先前往指定网关页面启用。":"The Designated Gateway plugin is globally disabled. Enable it on its page before saving.","一般":"General","一键安装并开启副屏":"Install & enable secondary screen","上传":"Upload","上传速率":"Upload rate","上次接入":"Last seen","上次接入：":"Last seen: ","上游":"Upstream","上游 NAT":"Upstream NAT","上游可能还有一层 NAT":"There may be another NAT upstream","上网信息":"Internet info","上网方式：":"Connection mode: ","下载":"Download","下载备份":"Download backup","下载速率":"Download rate","不可用":"Unavailable","中 (60%)":"Medium (60%)","为爱发电 · 请作者喝杯咖啡":"Support the author · Buy a coffee","主机名仅支持英文字母、数字和短横线（-），不能包含中文、空格或特殊字符（可留空）":"Hostname may only contain letters, digits and hyphens (-); no spaces or special characters (optional)","主机名（可选）":"Hostname (optional)","主页":"Home","主题与仪表盘设置":"Theme & dashboard settings","云帆 V7 副屏组件已安装并启动！":"CloudFan V7 secondary screen installed & started!","云帆 V7 时钟":"CloudFan V7 clock","仅外网":"WAN only","仅看：":"Show only: ","今日":"Today","今日 ":"Today ","今日 · ":"Today · ","今日全家庭每小时上下行流量":"Today hourly household up/down traffic","今日共 ":"Today total ","今日按小时统计已启动，随家庭流量自动累积":"Hourly stats for today are active and accumulate automatically","今日流量":"Today's traffic","从备份恢复":"Restore from backup","低 (25%)":"Low (25%)","使用官网 CDN 国内加速（mao.fan，失败自动切换直连）":"Use official CDN with China acceleration (mao.fan, fallback to direct)","例如 ":"e.g. ","例如 192.168.1.100":"e.g. 192.168.1.100","例如：wan1,wan2 或 eth0 对应接口名":"e.g. wan1,wan2 or interface name like eth0","供电电压: ":"Supply voltage: ","保存":"Save","保存中…":"Saving...","保存失败":"Save failed","保存失败：":"Save failed: ","保存并应用":"Save & apply","保存并生效":"Save & apply","信号强度":"Signal strength","信道 ":"Channel ","偏置电流: ":"Bias current: ","允许副屏时钟页显示主 Wi-Fi 扫码入网":"Allow secondary screen clock to show main Wi-Fi QR code","光模块":"Optical module","光模块温度":"Optical module temperature","光路状态":"PON link status","全双工":"Full duplex","全家合计":"Household total","全部":"All","全部终端":"All clients","全锥形 NAT 已开启":"Full-cone NAT enabled","全锥形 NAT 当前已关闭":"Full-cone NAT currently disabled","八核":"8-core","公网 IPv4":"Public IPv4","公网 IPv4 结果无法确认":"Public IPv4 could not be determined","公网直连":"Public direct","六核":"6-core","共 ":"Total ","共 — 条":"Total — entries","共显示 ":"Showing ","关系图":"Graph view","关闭":"Close","关闭接管后自动恢复原厂屏幕；息屏后轻点屏幕任意位置唤醒。":"Disabling restores the stock screen; tap anywhere to wake when blank.","关闭提示":"Dismiss","其他协议":"Other protocols","内存":"Memory","内置纯流体渐变（零网络请求）":"Built-in fluid gradient (no network requests)","再次点击节点进入详情 ·":"Click a node again for details ·","分配方式":"Allocation","切换到「含内网」":"Switch to Include LAN","切换客户端排序方式":"Toggle client sort order","刚刚":"Just now","刚刚离线":"Just went offline","制式: ":"Standard: ","刷新":"Refresh","前往 mao.fan/mynat 在线检测 NAT 类型":"Visit mao.fan/mynat to check NAT type online","剩余 ":"Remaining ","副屏安装失败：":"Secondary screen install failed: ","副屏运行中":"Secondary screen running","加速 ×":"Accelerate ×","动态分配":"Dynamic","包含界面优化与问题修复，建议升级到最新版本。":"Includes UI improvements and bug fixes; upgrading is recommended.","匹配 ":"Matched ","十二核":"12-core","十六核":"16-core","升级中…":"Upgrading...","半双工":"Half duplex","协议":"Protocol","单核":"1-core","历史记录":"History","原厂屏幕":"Stock screen","原始主机名":"Original hostname","原生零依赖 C 渲染引擎（约 155 KB，内存 < 500 KB），安装后自动接管副屏并支持随时切回原厂屏。":"Native zero-dependency C rendering engine (~155 KB, RAM < 500 KB); takes over the secondary screen on install and can switch back to stock anytime.","及主题配置":"and theme settings","双 WAN 正常":"Dual WAN OK","双列并排（默认，紧凑单行）":"Two columns side by side (default, compact single row)","双核":"2-core","发 ":"TX ","发光功率: ":"TX power: ","发布于 ":"Released ","发布页 ↗":"Release page ↗","发现新版本":"New version available","取消":"Cancel","取消静态绑定":"Remove static lease","取消高亮":"Clear highlight","可调整协议、筛选条件或搜索词":"Try adjusting the protocol, filters, or search term","可选，仅支持英文字母、数字和 -":"Optional; letters, digits and - only","台式机":"Desktop","合计":"Total","含内网":"Include LAN","启动失败：":"Failed to start: ","启用 MaoFan 副屏接管":"Enable MaoFan secondary screen takeover","四核":"4-core","在线":"Online","在线 ":"online ","在线 0":"0 online","基础模式 · 20 MHz":"Basic · 20 MHz","备份文件过大（上限 64 KB）":"Backup file too large (64 KB limit)","备份自定义设备名称、图标、接入方式，以及已保存的主题和仪表盘设置。重装或换路由器后，可用此 JSON 文件恢复。":"Backs up custom device names, icons, access methods, and saved theme & dashboard settings. Use this JSON to restore after reinstall or router replacement.","复制":"Copy","多 WAN 正常（":"Multi-WAN OK (","多 WAN 聚合发送速率":"Multi-WAN aggregate TX rate","多 WAN 聚合接收速率":"Multi-WAN aggregate RX rate","多个地址用空格或逗号分隔，如 223.5.5.5, 119.29.29.29":"Separate multiple addresses with spaces or commas, e.g. 223.5.5.5, 119.29.29.29","字母顺序固定不变":"Fixed alphabetical order","存储":"Storage","安装中：":"Installing: ","实时流量":"Live traffic","实时趋势":"Live trend","实时连接监控":"Live connection monitor","客户端":"Clients","客户端（共 ":"Clients (","容器/VM":"Container / VM","导入失败":"Import failed","导入失败：":"Import failed: ","导入成功：已恢复 ":"Import successful: restored ","导出失败":"Export failed","导出失败：":"Export failed: ","导航栏位置":"Navigation position","尚未检测":"Not yet checked","尚未检测公网 IPv4":"Public IPv4 not yet checked","局域网终端 · ":"LAN clients · ","屏幕亮度":"Screen brightness","展开侧边栏":"Expand sidebar","展开全部":"Expand all","左侧边栏（默认，支持 68px 折叠图标栏）":"Left sidebar (default; supports 68px collapsed icon bar)","已保存并生效":"Saved and applied","已关闭":"Disabled","已匹配 ":"Matched ","已取消静态绑定":"Static lease removed","已启用 ":"Enabled ","已复制":"Copied","已复制 ✓":"Copied ✓","已复制前缀 ✓":"Prefix copied ✓","已导出主题配置与 ":"Exported theme settings and ","已建立":"Established","已建立 ":"Established ","已开启":"Enabled","已暂停自动刷新":"Auto-refresh paused","已注册":"Registered","已用 ":"Used ","已绑定":"Bound","已运行 ":"Uptime ","已运行 —":"Uptime —","已连接":"Connected","已连接 ":"Connected ","已连接 · ":"Connected · ","已配置静态绑定":"Static lease configured","常亮":"Always on","常用入口":"Quick links","平板":"Tablet","应用中…":"Applying...","底噪 ":"Noise floor ","开启静默版本更新提醒（每 24 小时检查一次）":"Silent version update check (every 24h)","当前为":"Current: ","当前仅显示连入 ":"Currently showing clients on ","当前使用内核默认算法 ":"Using kernel default algorithm ","当前后端暂不支持导入":"Import is not supported by the current backend","当前后端暂不支持导出":"Export is not supported by the current backend","当前已保存的主机名包含非法的中文或特殊字符，可能导致 dnsmasq 异常，请修改为英文字母/数字/短横线或清空后重新保存。":"The saved hostname contains invalid characters that may break dnsmasq. Use letters, digits or hyphens, or clear it and save again.","当前已是最新版本 v":"Already on latest version v","当前筛选条件下没有可展示的连接关系":"No connections to display with the current filters","当前筛选条件下没有活跃连接":"No active connections with the current filters","待关闭":"Closing","待检测":"Pending","必应每日 4K 风景（默认）":"Bing daily 4K wallpaper (default)","忽略此版本":"Ignore this version","总计":"Total","恢复跟随系统）":"follow system)","恢复默认":"Restore defaults","或通过 SSH 手动升级：":"Or upgrade manually via SSH: ","手动指定 · ":"Manual · ","手机":"Phone","打印机":"Printer","折叠侧边栏":"Collapse sidebar","拥塞控制":"Congestion control","拥有公网 IPv4":"Has public IPv4","指定网关":"Designated Gateway","指定网关 ›":"Designated Gateway ›","按今日 / 本月总流量降序":"Sort by today/month total traffic (desc)","按名称":"By name","按实时速率":"By live rate","按流量":"By traffic","按累计流量":"By total traffic","按终端筛选连接":"Filter connections by client","按设备名称":"By device name","按连接数":"By connection count","按速率":"By rate","接入方式":"Access","接口 ":"Interface ","搜索设备名、IP 或端口…":"Search device name, IP or port...","摄像头":"Camera","收 ":"RX ","收光功率: ":"RX power: ","收起":"Collapse","收起列表":"Collapse list","数据接口不可用":"Data API unavailable","数据更新失败：":"Failed to update data: ","新版本 v":"New version v","旁路由":"Bypass gateway","旁路由 · 已联网":"Bypass gateway · Online","旁路由：经 LAN 口接入上游网络 · ":"Bypass gateway: upstream via LAN port · ","无 DHCP 租约":"No DHCP lease","无加密":"Unencrypted","无法启动副屏安装":"Cannot start secondary screen install","无法启动在线升级":"Cannot start online upgrade","无法完整判定":"Cannot determine fully","无法开始检测：":"Cannot start check: ","无法请求更新源":"Cannot reach update source","无活跃租约":"No active lease","无线信号 ":"Wi-Fi signal ","无线信号强度":"Wi-Fi signal strength","无线射频芯片温度":"Wi-Fi radio chip temperature","无线网络":"Wireless network","无线规格":"Wi-Fi standard","无线连接质量":"Wi-Fi link quality","昨天 ":"Yesterday ","显示密码":"Show password","显示或隐藏密码":"Show or hide password","智能家居":"Smart home","暂停刷新":"Pause refresh","暂无在线客户端":"No online clients","暂无已发现设备":"No discovered devices","暂无离线客户端记录":"No offline client records","暂时静默":"Mute temporarily","暂未检测到 nlbwmon 或内核 conntrack 流量计数，单设备流量暂不可用。":"Neither nlbwmon nor kernel conntrack accounting detected; per-device traffic is unavailable.","最后在线":"Last seen","最后在线：":"Last seen: ","最近 ":"Last ","最近 7 天全家庭每日上下行流量":"Household daily up/down traffic over the last 7 days","最近 7 天每日上下行流量柱状图":"Daily up/down traffic bar chart for the last 7 days","有线":"Wired","有线接入":"Wired access","未安装":"Not installed","未开启硬件加速、SFE 或软件流量卸载":"Hardware acceleration, SFE, and software flow offload are disabled","未插入设备":"No device inserted","未检测":"Not checked","未检测到 TCP 拥塞控制算法":"TCP congestion control not detected","未注册":"Not registered","未知":"Unknown","未知协议":"Unknown protocol","未联网":"Offline","未能解析版本信息":"Failed to parse version info","未获取地址":"No address","未连接":"Disconnected","本地目录轮播（/www/luci-static/maofan/background/）":"Local folder slideshow (/www/luci-static/maofan/background/)","本月":"This month","本月上传":"Monthly upload","本月下载":"Monthly download","本月总计":"Monthly total","本次会话不再提示":"Don't remind again this session","来源终端":"Source client","极佳":"Excellent","查看 MaoFan 主题 GitHub 发布页":"View MaoFan GitHub releases","查看 MaoFan 主题 GitHub 项目主页":"View MaoFan GitHub repository","查看全部 ":"View all ","查看备份说明":"View backup info","查看新版本更新说明":"View release notes","查看明细 ›":"View details ›","查看该设备连接":"View connections for this device","查看该设备连接 (":"View connections for this device (","查看详情":"View details","查看配置备份说明":"View backup info","桥接: ":"Bridge: ","检查中…":"Checking...","检查更新":"Check for updates","检查更新失败，请确认外网连接后重试":"Update check failed; verify internet connectivity and retry","检测中":"Detecting","检测中…":"Detecting...","检测到云帆 V7 1.47 寸副屏":"CloudFan V7 1.47-inch secondary screen detected","检测已过期":"Check expired","检测结果已过期，请重新检测":"Check result expired; please run again","模块温度: ":"Module temperature: ","正在下载副屏组件…":"Downloading secondary screen component...","正在启动后台升级任务…":"Starting background upgrade task...","正在安装副屏组件…":"Installing secondary screen component...","正在执行在线升级…":"Performing online upgrade...","正在读取实时连接…":"Reading live connections...","正在读取路由器数据…":"Reading router data...","正在读取静态 IP 配置…":"Reading static IP config...","正在采集真实流量…":"Collecting actual traffic...","此设备未提供温度":"No temperature available for this device","每 ":"Every ","活跃":"Active","活跃优先 · 待机防跳动":"Active first · idle anti-flicker","活跃会话 ":"active sessions ","活跃在线":"Active online","活跃连接":"Active connections","流量":"Traffic","流量与统计":"Traffic & stats","流量加速":"Traffic acceleration","浅色":"Light","浅色模式":"Light mode","测 NAT ↗":"Test NAT ↗","深浅模式切换":"Toggle light/dark mode","深色":"Dark","深色模式":"Dark mode","清除筛选 ×":"Clear filter ×","温度":"Temperature","温度显示方式":"Temperature display","游戏机":"Game console","点击取消筛选，显示全部在线设备":"Click to clear filter and show all online devices","点击复制 IPv6 PD 前缀":"Click to copy IPv6 PD prefix","点击复制 IPv6 地址":"Click to copy IPv6 address","点击换一张壁纸":"Click for another wallpaper","点击查看实时连接明细":"Click to view live connection details","点击查看连接在 ":"Click to view connections in ","点击清除当前设备筛选，恢复查看全部设备":"Click to clear device filter and show all devices","物理协商速率":"Negotiated link rate","物理接口":"Physical interface","状态":"Status","状态 ":"Status ","电视":"TV","留空自动读取系统固件名（如 OpenWrt / ImmortalWrt）":"Leave blank to auto-detect firmware name (e.g. OpenWrt / ImmortalWrt)","登录页壁纸模式":"Login wallpaper mode","监控上联接口":"Monitor uplink interface","目标 IP":"Destination IP","目标地址":"Destination","目标服务器 · ":"Destination server · ","目标聚合":"Destination aggregation","硬件加速":"HW accel.","硬件流卸载":"Hardware flow offload","硬件状态":"Hardware status","确定重启":"Confirm reboot","离线":"Offline","离线 ":"offline ","离线 0":"0 offline","离线状态":"Offline status","离线终端":"Offline clients","租约有效":"Lease active","空调家电":"AC / appliance","立即刷新页面":"Refresh page now","立即在线升级":"Upgrade now","笔记本":"Laptop","第 ":"#","等待关闭":"Closing","等待检测":"Awaiting check","等待首次网关延迟探测":"Waiting for first gateway latency probe","筛选":"Filter","管理 ›":"Manage ›","系统日志":"System log","累计 ":"cumulative ","纵向对齐（与 CPU / 内存 / 存储等宽对齐）":"Vertical alignment (same width as CPU / Memory / Storage)","线宽=流量":"Line width = traffic","线宽=连接数":"Line width = connections","线宽=速率":"Line width = rate","终端详情":"Client details","统计范围":"Stats period","继续刷新":"Keep refreshing","编辑名称、接入方式与图标":"Edit name, access method, and icon","网关延迟":"Gateway latency","网关未响应 ICMP（可能被上游禁用）":"Gateway did not respond to ICMP (may be blocked upstream)","网络信息":"Network info","网络接口":"Network interfaces","网络检测中":"Checking network","网络正常":"Network OK","网络状态":"Network status","腾讯 DNS (119.29.29.29)":"Tencent DNS (119.29.29.29)","自动":"Auto","自动息屏":"Auto screen off","自动识别单/多 WAN，旁路由自动回退到 LAN，也可手动指定接口。":"Auto-detects single/multi WAN and falls back to LAN in bypass mode; interfaces can also be set manually.","自动识别（推荐：支持单/多 WAN 与旁路由）":"Auto-detect (recommended: single/multi WAN & bypass mode)","自动识别（默认）":"Auto-detect (default)","自定义 DNS":"Custom DNS","自定义 DNS 不能为空，请填写至少一个 IPv4 地址":"Custom DNS cannot be empty; enter at least one IPv4 address","自定义品牌标题":"Custom brand title","自定义壁纸":"Custom wallpaper","自定义多接口列表（如 wan1,wan2）…":"Custom interface list (e.g. wan1,wan2)...","良好":"Good","解绑中…":"Unbinding...","解绑失败：":"Unbind failed: ","设备":"Device","设备与服务器连接关系图":"Device-to-server connection graph","设备名称":"Device name","设备图标":"Device icon","设备近期流量趋势":"Recent device traffic trend","该无线网络下暂无在线设备":"No online devices on this wireless network","请手动复制":"Please copy manually","请检查网络连接":"Please check your network connection","请输入有效的 IPv4 地址，例如 192.168.1.100":"Enter a valid IPv4 address, e.g. 192.168.1.100","请输入管理密码":"Enter admin password","读取失败：":"Read failed: ","读取连接失败：":"Failed to read connections: ","读取静态 IP 配置失败":"Failed to read static IP config","赞赏支持":"Donate / support","超时":"Timeout","趋势数据积累中…":"Collecting trend data...","跟随主路由（不指定）":"Follow main router (unset)","跟随默认":"Follow default","路由/AP":"Router / AP","路由器到默认网关 ":"Router to default gateway ","路由器状态":"Router status","路由器管理登录":"Router admin login","路由器自身":"Router itself","软件包":"Packages","软件卸载":"SW offload","较弱":"Weak","输入名称（留空恢复：":"Enter name (leave blank to restore: ","输入自定义名称（留空恢复默认）":"Enter custom name (leave blank for default)","运行中":"Running","近 7 天":"Last 7 days","近 7 天按日统计已开启，随流量自动累积":"7-day daily stats are active and accumulate automatically","近 7 天统计已启动，随家庭流量自动累积":"7-day stats are active and accumulate with household traffic","近期曾在线":"Recently online","远程 ":"Remote ","连接中":"Connecting","连接中 ×":"Connecting ×","连接列表":"Connection list","连接数":"Connections","连接池占用":"Connection pool usage","连接状态":"Connection status","连接质量":"Link quality","连线粗细":"Line thickness","退出":"Log out","速率按 30 秒周期估算，受硬件加速影响":"Rates estimated over 30s; may be affected by hardware acceleration","配置备份与恢复":"Config backup & restore","重启失败：":"Reboot failed: ","重启期间网络会暂时断开，确定继续吗？":"Network will briefly disconnect during reboot. Continue?","重启路由器":"Reboot router","重新排序节点":"Re-sort nodes","重新检测 NAT 类型":"Re-detect NAT type","重试在线升级":"Retry online upgrade","重试安装副屏":"Retry secondary screen install","防火墙":"Firewall","阿里 DNS (223.5.5.5 / 223.6.6.6)":"AliDNS (223.5.5.5 / 223.6.6.6)","随机切换背景壁纸":"Random wallpaper rotation","隐藏密码":"Hide password","需在线检测":"Online test required","静态 IP":"Static IP","静态 IP 分配":"Static IP assignment","静态 IP 配置已生效":"Static IP configuration applied","静态 IPv4 地址":"Static IPv4 address","静态地址 / 未知":"Static address / unknown","静态绑定":"Static lease","音箱":"Speaker","顶部导航栏（桌面端横排菜单，正文全宽展示）":"Top navbar (horizontal menu on desktop, full-width content)","高 (100%)":"High (100%)","默认网关":"Default gateway","默认首页":"Default home page","（在线）":" (online)","（手动，点":"(manual, click","（旁路由模式 · ":"(bypass mode · ","（最佳性能）":" (best performance)","（离线）":" (offline)","（跟随系统）":"(follow system)","（软件加速，未开启硬件加速）":" (software acceleration, hardware offload disabled)","，未开启 BBR":", BBR not enabled","，正在重新采集上联数据…":", re-collecting uplink data...","，部分加速流量可能绕过内核统计，导致实时速率或单设备流量偏低/偏高。":", some accelerated traffic may bypass kernel accounting, causing inaccurate live rates or per-device traffic.","CPE/WAN 实际接收速率":"CPE/WAN actual RX rate","实际接收速率":"Actual RX rate","实际发送速率":"Actual TX rate","Einat eBPF 全锥形 NAT 已开启":"Einat eBPF full-cone NAT enabled","无光信号":"No optical signal","注册中":"Registering","CPE/WAN 实际发送速率":"CPE/WAN actual TX rate","LAN 实际接收速率":"LAN actual RX rate","LAN 实际发送速率":"LAN actual TX rate","CPE 实际接收速率":"CPE actual RX rate","CPE 实际发送速率":"CPE actual TX rate","网口 ":"Port ","有线／待识别":"Wired / unknown","无线／待识别":"Wi-Fi / unknown","展开全部在线客户端（共 ":"Expand all online clients (","展开全部离线客户端（共 ":"Expand all offline clients (","本月流量":"This month's traffic","近 7 天流量":"Last 7 days traffic","）":")"};
var EN_PATTERNS = [
	[/^网口 (\S+) 实际接收速率$/, 'Port $1 actual RX rate'],
	[/^网口 (\S+) 实际发送速率$/, 'Port $1 actual TX rate'],
	[/^网口 (\S+) 实际$/, 'Port $1 '],
	[/^(.+?) 实际接收速率$/, '$1 actual RX rate'],
	[/^(.+?) 实际发送速率$/, '$1 actual TX rate'],
	[/^(WAN|LAN|CPE) 未连接$/, '$1 disconnected']
];
function tr(s) {
	var lang = (typeof document !== 'undefined' && document.documentElement.lang) ||
		(typeof navigator !== 'undefined' && navigator.language) || '';
	if (!/^en([-_]|$)/i.test(lang))
		return s;
	var v = EN_DICT[s];
	if (v != null) return v;
	if (/[\u4e00-\u9fff]/.test(s)) {
		for (var i = 0; i < EN_PATTERNS.length; i++) {
			if (EN_PATTERNS[i][0].test(s))
				return s.replace(EN_PATTERNS[i][0], EN_PATTERNS[i][1]);
		}
	}
	return s;
}

// Only translate reserved system-generated device names; user-defined names stay untouched.
var SYS_NAMES = { '路由器自身': 'Router itself' };
function trName(s) {
	var lang = (typeof document !== 'undefined' && document.documentElement.lang) ||
		(typeof navigator !== 'undefined' && navigator.language) || '';
	if (!/^en([-_]|$)/i.test(lang)) return s;
	return SYS_NAMES[s] != null ? SYS_NAMES[s] : s;
}

// Insert a space only in English UI when concatenating Chinese phrases that had no space.
function sp() {
	var lang = (typeof document !== 'undefined' && document.documentElement.lang) ||
		(typeof navigator !== 'undefined' && navigator.language) || '';
	return /^en([-_]|$)/i.test(lang) ? ' ' : '';
}

return baseclass.extend({
	public4: public4,
	trName: trName,
	sp: sp,
	ipStatus: ipStatus,
	uplink: uplink,
	wanRateKey: wanRateKey,
	delta: delta,
	cpu: cpu,
	mergeHistory: mergeHistory,
	rateParts: rateParts,
	rate: rate,
	bytes: bytes,
	compareVersion: compareVersion,
	summarizeWans: summarizeWans,
	pickActiveWan: pickActiveWan,
	tr: tr
});
