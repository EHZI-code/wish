// GET /api/status — 로그인한 사용자가 호출하면 "데이터베이스"와 "메일 보내기(Gmail 비밀번호)"가 지금 정상인지 점검해서 알려준다.
// 메일은 실제로 보내지 않고, Gmail에 로그인만 해 본다. 필요한 키는 api/backup.js 와 같다 (GMAIL_USER, GMAIL_APP_PASSWORD).
// 선택: Vercel 환경변수 ADMIN_EMAIL 을 만들면, 그 이메일로 로그인한 사람에게만 점검 결과를 보여준다 (다른 가입자에게는 숨김).
const nodemailer = require('nodemailer');

const SUPABASE_URL = 'https://ukjbqpezqzgfbmgtyltp.supabase.co';
const SUPABASE_KEY = 'sb_publishable_vziMDIRtG4w-jz9Uc3h0yA_clIQqKYD';

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), ms))]);
}

async function checkDb(token) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const r = await fetch(SUPABASE_URL + '/rest/v1/items?select=id&limit=1', {
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token },
      signal: ctrl.signal,
    });
    return r.ok ? { ok: true } : { ok: false, reason: 'down' };
  } catch (e) {
    return { ok: false, reason: 'down' };
  } finally {
    clearTimeout(timer);
  }
}

async function checkMail() {
  const gUser = process.env.GMAIL_USER;
  const gPass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s/g, '');
  if (!gUser || !gPass) return { ok: false, reason: 'no_key' };
  try {
    const t = nodemailer.createTransport({
      service: 'gmail', auth: { user: gUser, pass: gPass },
      connectionTimeout: 7000, greetingTimeout: 7000, socketTimeout: 7000,
    });
    await withTimeout(t.verify(), 8000);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e && e.code === 'EAUTH' ? 'auth' : 'network' };
  }
}

module.exports = async (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) { res.status(401).json({ error: 'login_required' }); return; }

  // 1) 로그인한 사람인지 확인 (이 호출 자체가 데이터베이스/로그인 서버가 응답하는지도 보여 준다)
  let email = '';
  try {
    const ur = await withTimeout(fetch(SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token },
    }), 8000);
    if (ur.status === 401 || ur.status === 403) { res.status(401).json({ error: 'login_required' }); return; }
    if (!ur.ok) { res.status(200).json({ db: { ok: false, reason: 'down' }, mail: null, at: new Date().toISOString() }); return; }
    const user = await ur.json();
    email = (user && user.email) || '';
  } catch (e) {
    res.status(200).json({ db: { ok: false, reason: 'down' }, mail: null, at: new Date().toISOString() });
    return;
  }

  // 2) 관리자만 보게 하는 설정이 있으면, 다른 사람에게는 결과를 숨긴다
  const admin = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (admin && email.toLowerCase() !== admin) { res.status(200).json({ hidden: true }); return; }

  // 3) 데이터베이스와 메일 점검 (동시에)
  const [db, mail] = await Promise.all([checkDb(token), checkMail()]);
  res.status(200).json({ db, mail, at: new Date().toISOString() });
};
