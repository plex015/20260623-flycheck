import { next } from '@vercel/functions';

const unauthorized = () =>
  new Response('Autentificare necesara.', {
    status: 401,
    headers: {
      'WWW-Authenticate': 'Basic realm="FlyCheck", charset="UTF-8"',
      'Cache-Control': 'no-store',
    },
  });

function decodeCredentials(header) {
  if (!header?.startsWith('Basic ')) return null;
  try {
    const decoded = atob(header.slice(6));
    const separator = decoded.indexOf(':');
    if (separator < 1) return null;
    return { username: decoded.slice(0, separator), password: decoded.slice(separator + 1) };
  } catch {
    return null;
  }
}

function safeEqual(a, b) {
  const left = String(a);
  const right = String(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    diff |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function configuredUsers() {
  return String(process.env.SITE_USERS || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const separator = entry.indexOf(':');
      return separator > 0
        ? { username: entry.slice(0, separator), password: entry.slice(separator + 1) }
        : null;
    })
    .filter(Boolean);
}

export const config = { matcher: ['/((?!favicon.ico).*)'] };

export default function middleware(request) {
  const users = configuredUsers();
  if (!users.length) {
    return new Response('SITE_USERS nu este configurat pe server.', {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const credentials = decodeCredentials(request.headers.get('authorization'));
  const allowed = credentials && users.some(
    (user) => safeEqual(user.username, credentials.username) & safeEqual(user.password, credentials.password),
  );
  return allowed ? next() : unauthorized();
}
