// GET /api/cron — 하루에 한 번 Vercel이 자동으로 호출해서, Supabase 데이터베이스에 가벼운 조회를 보낸다.
// 무료 Supabase 프로젝트가 "일주일 동안 사용 없음"으로 일시정지되는 것을 막기 위한 기능이다.
// 앱이 평소에 쓰는 공개용 키만 사용한다 (마스터키 불필요).
// 선택: Vercel 환경변수 CRON_SECRET 을 만들어 두면, Vercel이 보내는 암호가 맞을 때만 실행된다.
const SUPABASE_URL = 'https://ukjbqpezqzgfbmgtyltp.supabase.co';
const SUPABASE_KEY = 'sb_publishable_vziMDIRtG4w-jz9Uc3h0yA_clIQqKYD';
const URL_ = SUPABASE_URL + '/rest/v1/items?select=id&limit=1';

async function attempt(label, headers) {
  try {
    const r = await fetch(URL_, { headers });
    let d = '';
    if (!r.ok) { try { d = (await r.text()).slice(0, 300); } catch (e) {} }
    return { how: label, status: r.status, ok: r.ok, detail: d };
  } catch (e) {
    return { how: label, ok: false, detail: 'network: ' + String(e && e.message || e).slice(0, 200) };
  }
}

module.exports = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== 'Bearer ' + secret) {
    res.status(401).json({ ok: false, error: 'unauthorized' });
    return;
  }
  const tries = [];
  // 1차: apikey만 (새 공개용 키 방식) / 2차: apikey + Authorization 둘 다
  tries.push(await attempt('apikey', { apikey: SUPABASE_KEY }));
  if (!tries[0].ok) {
    tries.push(await attempt('apikey+bearer', { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY }));
  }
  const last = tries[tries.length - 1];
  if (last.ok) {
    res.status(200).json({ ok: true, v: 3, status: last.status, via: last.how, at: new Date().toISOString() });
  } else {
    res.status(502).json({ ok: false, v: 3, status: last.status, detail: last.detail, tries });
  }
};
