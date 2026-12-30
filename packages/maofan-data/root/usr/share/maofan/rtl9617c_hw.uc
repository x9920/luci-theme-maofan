// RTL9617C hardware offload accounting for MaoFan collector.
// Why: with PE/TE hardware flow offload, nf_conntrack stops seeing offloaded
// packets, so conntrack-based per-client accounting under-counts.
//
// Accurate sources on RTL9617C (same data as the QoS v2 hardware behavior audit):
//   /sys/kernel/debug/rtl9617c_te/audit    - L3TE POL2 64-bit hardware MIBs,
//                                            aggregate UL/DL bytes & packets
//   /sys/kernel/debug/rtl9617c_te/hostpol  - per-MAC L3TE POL1 hardware MIBs,
//                                            counting-only mode (kbps=0 0:
//                                            fixed MIB slot, no vmeter, no limit)
//
// Hostpol counters live on the MAC table entry, not on individual hardware
// flows, so flow aging / short-lived connections never lose bytes.
import * as fs from 'fs';

const HOSTPOL_PATH = '/sys/kernel/debug/rtl9617c_te/hostpol';
const AUDIT_PATH = '/sys/kernel/debug/rtl9617c_te/audit';
const HOSTPOL_MAX_ENTRIES = 32;
const MAC_RE = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/;

function can_read(path) {
	try {
		return !!fs.access(path, 'r');
	} catch (e) {
		return false;
	}
}

function kv_line(s) {
	let kv = {};
	for (let tok in split(s, /\s+/)) {
		let eq = index(tok, '=');
		if (eq > 0)
			kv[substr(tok, 0, eq)] = substr(tok, eq + 1);
	}
	return kv;
}

export function rtl9617c_hw_available() {
	return can_read(HOSTPOL_PATH) && can_read(AUDIT_PATH);
}

// Drain read-clear hardware MIBs into the driver's persistent u64 accumulators
// (`h->rx` / `h->tx` in ni_te_flow.c te_hostpol_mib_sample_locked()).
export function hostpol_sample_mib() {
	try {
		fs.writefile(HOSTPOL_PATH, 'mib all\n');
		return true;
	} catch (e) {
		return false;
	}
}

// Aggregate POL2 hardware MIB (global UL/DL, matches the hardware audit UI).
export function read_pol2_audit() {
	if (!can_read(AUDIT_PATH))
		return null;
	let raw = null;
	try {
		raw = fs.readfile(AUDIT_PATH) ?? '';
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

// Read per-MAC persistent hardware byte totals from hostpol debugfs.
// Returns { available, entries_used, entries_max, macs: [...], totals: { mac: {rx, tx} } }
// IMPORTANT direction mapping (verified against live router + ni_te_flow.c):
//   hostpol rx = INGRESS (LAN -> WAN = uplink)   -> MaoFan tx (upload)
//   hostpol tx = EGRESS  (WAN -> LAN = downlink) -> MaoFan rx (download)
export function read_hostpol_totals() {
	if (!can_read(HOSTPOL_PATH))
		return null;
	let raw = null;
	try {
		raw = fs.readfile(HOSTPOL_PATH) ?? '';
	} catch (e) {
		return null;
	}
	let out = {
		available: true,
		entries_used: 0,
		entries_max: HOSTPOL_MAX_ENTRIES,
		macs: [],
		totals: {}
	};
	let current_mac = null;
	for (let line in split(raw, '\n')) {
		let s = trim(line);
		if (s == '')
			continue;
		let hdr = match(s, /^hostpol:\s*([0-9]+)\/([0-9]+)/);
		if (hdr != null) {
			out.entries_used = +hdr[1];
			out.entries_max = +hdr[2];
			continue;
		}
		let m1 = match(s, /^\[\s*([0-9]+)\]\s+([0-9a-fA-F:]{17})\s/);
		if (m1 != null) {
			current_mac = lc(m1[2]);
			push(out.macs, current_mac);
			continue;
		}
		if (current_mac == null)
			continue;
		let m3 = match(s, /^rx=([0-9]+)\s+tx=([0-9]+)/);
		if (m3 != null) {
			out.totals[current_mac] = {
				rx: +(m3[2] || 0),
				tx: +(m3[1] || 0)
			};
			current_mac = null;
		}
	}
	return out;
}

// Register counting-only hostpol entries for known LAN clients.
// kbps=0 0 allocates a fixed POL1 MIB slot (0xC0+idx SA / 0xE0+idx DA) without
// consuming any of the 32 rate-limit vmeters, and does not limit bandwidth.
// Existing QoS v2 rate-limit entries are kept untouched and reused.
export function ensure_hostpol_counting(macs) {
	let cur = read_hostpol_totals();
	if (!cur)
		return null;
	let existing = {};
	for (let m in cur.macs)
		existing[m] = true;
	let free = cur.entries_max - cur.entries_used;
	if (free > 0) {
		for (let raw_mac in macs) {
			if (free <= 0)
				break;
			let m = lc(trim('' + (raw_mac ?? '')));
			if (!match(m, MAC_RE) || exists(existing, m))
				continue;
			try {
				fs.writefile(HOSTPOL_PATH, 'add ' + m + ' 0 0\n');
				existing[m] = true;
				free--;
			} catch (e) {
				break;
			}
		}
	}
	return cur;
}
