// ai-office/scripts/doongi-say.mjs
// 둥이(또는 다른 비서)가 오피스에 말을 남기거나 상태를 바꾸는 CLI 예제입니다.
// 자동 응답·웹훅을 붙일 때 이 두 API 만 호출하면 됩니다.
//
//   node scripts/doongi-say.mjs "오늘 일정 정리해서 올려뒀어요!"
//   node scripts/doongi-say.mjs --agent gpt --status away --bubble "잠깐 자리 비웠어요"
//   OFFICE_URL=http://127.0.0.1:4317 OFFICE_API_KEY=... node scripts/doongi-say.mjs "안녕하세요"

const url = process.env.OFFICE_URL || 'http://127.0.0.1:4317';
const key = process.env.OFFICE_API_KEY || 'dev-api-key-doongi';

const args = process.argv.slice(2);
const opts = { agent: 'doongi', status: null, bubble: null, text: [] };
for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (a === '--agent') opts.agent = args[++i];
  else if (a === '--status') opts.status = args[++i];
  else if (a === '--bubble') opts.bubble = args[++i];
  else opts.text.push(a);
}

const call = (path, body) =>
  fetch(`${url}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Api-Key': key },
    body: JSON.stringify(body),
  }).then(async (r) => {
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${r.status} ${data.error || ''}`);
    return data;
  });

try {
  if (opts.status || opts.bubble) {
    const res = await call(`/api/agents/${opts.agent}/status`, {
      status: opts.status || undefined,
      bubble: opts.bubble || undefined,
    });
    console.log(`상태 변경: ${res.agent.name} → ${res.agent.status} / "${res.agent.bubble}"`);
  }
  const text = opts.text.join(' ');
  if (text) {
    const res = await call('/api/messages', { authorId: opts.agent, text });
    console.log(`메시지 전송: ${res.message.authorName} → "${res.message.text}"`);
  }
  if (!opts.status && !opts.bubble && !text) {
    console.log('사용법: node scripts/doongi-say.mjs "보낼 말" [--agent doongi] [--status online|away|offline] [--bubble "상태 말풍선"]');
  }
} catch (err) {
  console.error('실패:', err.message, `\n(서버 ${url} 가 켜져 있는지, API 키가 맞는지 확인해 주세요)`);
  process.exit(1);
}
