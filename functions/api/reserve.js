// 사전예약 접수 → 디스코드 알림
// Cloudflare Pages가 /api/reserve 주소로 자동 연결합니다.
// 필요한 환경 변수 (Cloudflare 대시보드 > 설정 > 변수 및 암호):
//   DISCORD_WEBHOOK_URL  (필수) 디스코드 웹후크 주소 — '암호화' 유형으로 저장
//   SITE_NAME            (선택) 알림 제목에 표시할 현장 이름
//   SHEET_WEBHOOK_URL    (선택) 구글 시트 백업용 Apps Script 주소

const TIMES = ["10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00"];
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });

export async function onRequestPost({ request, env }) {
  // 다른 사이트에서 이 주소로 보내는 요청 차단
  const origin = request.headers.get("Origin");
  if (origin && new URL(origin).host !== new URL(request.url).host) {
    return json({ ok: false, error: "forbidden" }, 403);
  }

  let d;
  try {
    d = await request.json();
  } catch {
    return json({ ok: false, error: "bad_request" }, 400);
  }

  // 숨김 칸이 채워져 있으면 스팸 로봇 → 성공한 척하고 버림
  if (d.website) return json({ ok: true });

  const name = String(d.name || "").trim().slice(0, 20);
  const phone = String(d.phone || "").replace(/\D/g, "");
  const date = String(d.date || "");
  const time = String(d.time || "");
  const src = String(d.src || "").replace(/[^\w가-힣.-]/g, "").slice(0, 30);

  if (!name) return json({ ok: false, error: "name" }, 400);
  if (!/^01[016789]\d{7,8}$/.test(phone)) return json({ ok: false, error: "phone" }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ ok: false, error: "date" }, 400);
  if (!TIMES.includes(time)) return json({ ok: false, error: "time" }, 400);
  if (d.agree !== true) return json({ ok: false, error: "agree" }, 400);
  if (!env.DISCORD_WEBHOOK_URL) return json({ ok: false, error: "not_configured" }, 500);

  const telFmt = phone.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3");
  const day = DAYS[new Date(date + "T12:00:00Z").getUTCDay()] ?? "";
  const now = new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
  const site = env.SITE_NAME || "효성 해링턴마레";

  const fields = [
    { name: "이름", value: name, inline: true },
    { name: "연락처", value: telFmt, inline: true },
    { name: "상담 희망", value: `${date} (${day}) ${time}` },
  ];
  if (src) fields.push({ name: "유입 경로", value: src, inline: true });
  fields.push({ name: "접수 시각", value: now, inline: true });

  const discord = await fetch(env.DISCORD_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: "사전예약 알림",
      allowed_mentions: { parse: [] }, // 이름 칸에 @everyone 등을 넣어도 전체 알림이 울리지 않게
      embeds: [{ title: `🏠 [${site}] 사전예약 접수`, color: 0x14244a, fields }],
    }),
  });

  // (선택) 구글 시트 백업 — 실패해도 예약 접수에는 영향 없음
  if (env.SHEET_WEBHOOK_URL) {
    try {
      await fetch(env.SHEET_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ site, name, phone: telFmt, date, time, src, at: now }),
      });
    } catch {}
  }

  if (!discord.ok) return json({ ok: false, error: "notify_failed" }, 502);
  return json({ ok: true });
}
