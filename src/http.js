import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';

const MAX_BODY = 200_000;

const blocked = new net.BlockList();
for (const [a, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]])
  blocked.addSubnet(a, bits, 'ipv4');
for (const [a, bits] of [['::', 128], ['::1', 128], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) blocked.addSubnet(a, bits, 'ipv6');

/** True for loopback, private, link-local (cloud metadata) and other non-public addresses. */
export function isPrivate(address) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return isPrivate(mapped[1]);
  const family = net.isIP(address);
  return !family || blocked.check(address, family === 6 ? 'ipv6' : 'ipv4') || /^::ffff:/i.test(address);
}

/**
 * HTTP for agents. Agents may be steered by text they read, so private addresses are refused.
 * The check runs on the address the socket will really use, which also defeats DNS rebinding.
 */
export function httpRequest({ method, url, headers = {}, body }, signal) {
  const u = new URL(url);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only http and https URLs are allowed.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && isPrivate(host)) throw new Error('Private network addresses are not allowed.');

  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      method, headers, agent: false, signal: AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]),
      lookup: (name, opts, cb) => dns.lookup(name, { ...opts, all: true }, (err, list) => {
        if (err) return cb(err);
        if (list.some(a => isPrivate(a.address))) return cb(new Error('Private network addresses are not allowed.'));
        return opts.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
      }),
    }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', d => {
        text += d;
        if (text.length > MAX_BODY) { res.destroy(); done(true); }
      });
      const done = cut => {
        const to = res.headers.location ? `\nLocation: ${res.headers.location}` : '';
        resolve(`HTTP ${res.statusCode}${to}\n\n${text.slice(0, MAX_BODY)}${cut ? '\n\n[Response cut at 200,000 characters]' : ''}`);
      };
      res.on('end', () => done(false));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}
