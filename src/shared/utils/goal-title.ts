export function deriveGoalTitle(objective: string): string {
  const lines = objective.split(/\r\n?|\n/u).map((line) => line.trim().replace(/^#{1,6}\s+/u, '')).filter(Boolean);
  const first = lines[0] ?? '';
  const issueIntro = /^((?:Issue|PR)\s+#\d+)\s*(?:\u306b(?:\u5bfe\u5fdc|\u5bfe\u51e6)(?:\u3059\u308b|\u3057\u307e\u3059)|\u3092(?:\u5b9f\u73fe|\u5b9f\u88c5)(?:\u3059\u308b|\u3057\u307e\u3059)|\u3092\u76f4(?:\u3059|\u3057\u307e\u3059))(?:[\u3002.]\s*|$)(.*)$/iu.exec(first);
  const englishIntro = /^(?:address|handle)\s+((?:issue|pr)\s+#\d+)[.:]\s*(.*)$/iu.exec(first);
  const intro = issueIntro ?? englishIntro;
  const detail = intro?.[2] || lines[1];
  const text = intro !== null && detail !== undefined ? `${intro[1]} · ${detail}` : first;
  const sentence = /^.*?(?:[\u3002\uff01\uff1f]|[.!?](?=\s|$))/u.exec(text)?.[0] ?? text;
  const limit = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(sentence) ? 44 : 72;
  const characters = [...sentence];
  return characters.length > limit ? `${characters.slice(0, limit - 1).join('')}…` : sentence;
}
