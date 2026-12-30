// RTL9617C hardware offload counters for MaoFan collector.
// Why: with PE/TE hardware flow offload, nf_conntrack stops seeing offloaded
// packets, so conntrack-based per-client and per-flow accounting under-counts.
//
// Accurate sources on RTL9617C (same data as the hardware behavior audit UI):
//   /sys/kernel/debug/rtl9617c_te/audit  - L3TE POL2 64-bit hardware MIBs,
//                                          aggregate UL/DL bytes & packets
//   /sys/kernel/debug/*.ethernet/flows   - FE hardware flow table, per-flow
//                                          64-bit bytes with hsrc/dst MAC
import * as fs from 'fs';

function kv_line(s) {
	let kv = {};
	for (let tok in split(s, /\s+/)) {
		let eq = index(tok, '=');
		if (eq > 0)
			kv[substr(tok, 0, eq)] = substr(tok, eq + 1);
	}
	return kv;
}

export function read_pol2_audit() {
	let path = '/sys/kernel/debug/rtl9617c_te/audit';
	try {
		if (!fs.access(path, 'r'))
			return null;
	} catch (e) {
		return null;
	}
	let raw = null;
	try {
		raw = fs.readfile(path) ?? '';
	} catch (e) {
		return null;
	}
	if (!length(trim(raw)))
		return null;
	let out = {
		available: true, enabled: false, groups: 0,
		ul_bytes: 0, dl_bytes: 0, ul_pkts: 0, dl_pkts: 0
	};
	for (let line in split(raw, '\n')) {
		let s = trim(line);
		if (s == '')
			continue;
		if (substr(s, 0, 14) == 'audit_enabled=') {
			let kv = kv_line(s);
			out.enabled = (kv.audit_enabled == '1');
			continue;
		}
		if (substr(s, 0, 4) != 'grp=')
			continue;
		let kv = kv_line(s);
		out.ul_bytes += +(kv.ul_bytes || 0);
		out.dl_bytes += +(kv.dl_bytes || 0);
		out.ul_pkts += +(kv.ul_pkts || 0);
		out.dl_pkts += +(kv.dl_pkts || 0);
		out.groups++;
	}
	return (out.enabled && out.groups > 0) ? out : null;
}

export function rtl9617c_wan_dev_set(wan_info) {
	let set = { pon0: true, 'pppoe-wan': true };
	for (let w in (wan_info?.wans ?? [])) {
		if (w?.device)
			set[w.device] = true;
		for (let c in (w?.candidates ?? []))
			if (c)
				set[c] = true;
	}
	for (let d in (wan_info?.up_devices ?? []))
		set[d] = true;
	return set;
}

// Returns { available: true, totals: { mac: { rx, tx } } } where rx = download
// bytes (WAN -> LAN) and tx = upload bytes (LAN -> WAN).
// For WAN->LAN flows the client MAC is dst; for LAN->WAN flows it is hsrc.
export function read_fe_flow_totals(wan_devs) {
	let files = [];
	try {
		files = fs.glob('/sys/kernel/debug/*.ethernet/flows') || [];
	} catch (e) {
		return null;
	}
	if (!length(files))
		return null;
	let wan = wan_devs ?? {};
	let totals = {};
	let seen = false;
	for (let f in files) {
		let raw = null;
		try {
			raw = fs.readfile(f) ?? '';
		} catch (e) {
			continue;
		}
		for (let line in split(raw, '\n')) {
			let s = trim(line);
			if (s == '')
				continue;
			let sp = index(s, ' ');
			let head = sp > 0 ? substr(s, 0, sp) : '';
			if (head != 'ipv4' && head != 'ipv6' && head != 'bridge')
				continue;
			let kv = kv_line(s);
			let in_dev = kv['in'] ?? '';
			let out_dev = kv.out ?? '';
			let in_wan = !!wan[in_dev];
			let out_wan = !!wan[out_dev];
			if (in_wan == out_wan)
				continue;
			let mac = in_wan ? lc(kv.dst ?? '') : lc(kv.hsrc ?? '');
			if (!match(mac, /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/))
				mac = in_wan ? lc(kv.hsrc ?? '') : lc(kv.dst ?? '');
			if (!match(mac, /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/))
				continue;
			let bytes = +(kv.bytes || 0);
			if (!(bytes > 0))
				continue;
			if (!totals[mac])
				totals[mac] = { rx: 0, tx: 0 };
			if (in_wan)
				totals[mac].rx += bytes;
			else
				totals[mac].tx += bytes;
			seen = true;
		}
	}
	return seen ? { available: true, totals: totals } : null;
}
