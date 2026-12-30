// Replaces personal data with neutral marks before a text leaves this Mac, and
// puts the real values back into the answer. The marks look like ⟦Personne 1⟧.
import type { Settings } from "./settings";

export interface Masked {
  kind: string;
  value: string;
  mark: string;
}
type Rule = {
  kind: string;
  pattern: RegExp;
  // Group holding the value, when a label comes before it.
  group?: number;
  // Returns the part to hide, or nothing.
  accept?: (value: string) => string | undefined;
};
const digits = (text: string) => text.replace(/\D/g, "");
function luhn(text: string) {
  const list = digits(text);
  let sum = 0;
  for (let i = 0; i < list.length; i++) {
    let n = Number(list[list.length - 1 - i]);
    if (i % 2) n = n > 4 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return list.length >= 13 && list.length <= 19 && sum % 10 === 0;
}
function iban(text: string) {
  const plain = text.replace(/\s/g, "").toUpperCase();
  if (plain.length < 15 || plain.length > 34) return false;
  let rest = 0;
  for (const c of plain.slice(4) + plain.slice(0, 4))
    for (const n of String(parseInt(c, 36))) rest = (rest * 10 + Number(n)) % 97;
  return rest === 1;
}
// French social security number and its two-digit key.
function nir(text: string) {
  const plain = text.replace(/\s/g, "").toUpperCase();
  const number = plain.slice(0, 13).replace("2A", "19").replace("2B", "18");
  return 97 - Number(BigInt(number) % 97n) === Number(plain.slice(13));
}
const secrets: Rule[] = [
  {
    kind: "Clé",
    pattern:
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[^]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  },
  {
    kind: "Clé",
    pattern:
      /\b(?:sk-[\w-]{16,}|(?:sk|rk|pk)_(?:live|test)_\w{10,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[abprs]-[\w-]{10,}|AKIA[A-Z0-9]{16}|AIza[\w-]{30,}|hf_\w{20,}|npm_\w{30,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,})/g,
  },
  // Credentials written inside an address.
  { kind: "Mot de passe", pattern: /:\/\/[^\s/:@]+:([^\s/@]+)@/g, group: 1 },
  {
    kind: "Mot de passe",
    pattern:
      /(?<![\p{L}\p{N}])(?:mots? de passe|mdp|password|passwd|pwd|passphrase|token|jeton|api[ _-]?key|client[ _-]?secret|cl[ée]s? (?:d['’])?api|cl[ée] wi-?fi|code (?:pin|wi-?fi|d['’]acc[èe]s|secret)|digicode)[*_`"]*(?:\s+[\p{L}\p{N}'’.-]+){0,3}?\s*(?::|=|\sest\s)[\s*_`"«]*([^\s`"»*|]{4,})/giu,
    group: 1,
  },
];
const bank: Rule[] = [
  {
    kind: "IBAN",
    pattern: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/gi,
    accept: (value) => {
      // The next word may have been taken for a last group.
      for (let v = value; v.length >= 15; v = v.replace(/ ?[^ ]*$/, "")) {
        if (iban(v)) return v;
        if (!v.includes(" ")) return;
      }
    },
  },
  {
    kind: "Carte",
    pattern: /(?<![\w./-])\d(?:[ -]?\d){12,18}(?![\w/-])/g,
    accept: (value) => (luhn(value) ? value : undefined),
  },
  {
    kind: "N° de sécu",
    pattern:
      /(?<![\w./-])[12] ?\d{2} ?(?:0[1-9]|1[0-2]|[2-9]\d) ?(?:\d{2}|2[AB]) ?\d{3} ?\d{3} ?\d{2}(?![\w/-])/gi,
    accept: (value) => (nir(value) ? value : undefined),
  },
];
const contacts: Rule[] = [
  { kind: "E-mail", pattern: /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi },
  {
    kind: "Téléphone",
    pattern:
      /(?<![\w./+-])(?:(?:\+|00)33[ .-]?(?:\(0\)[ .-]?)?|0)[1-9](?:[ .-]?\d{2}){4}(?![\w/]|[.-]\d)/g,
  },
  {
    kind: "Téléphone",
    pattern: /(?<![\w./+-])\+\d{1,3}(?:[ .-]?\(?\d{1,4}\)?){3,6}(?![\w/])/g,
    accept: (value) => (digits(value).length >= 9 ? value : undefined),
  },
];
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const whole = (text: string, flags: string) =>
  new RegExp(
    "(?<![\\p{L}\\p{N}])" +
      escape(text.normalize("NFC")).replace(/\s+/g, "\\s+") +
      "(?![\\p{L}\\p{N}])",
    flags,
  );
const mark = /[⟦[]\s*([\p{L}°][\p{L}\p{N}°.’' -]*? \d+)\s*[⟧\]]/gu;

export function masker(
  settings: Settings,
  people: string[] = [],
  // Values the user chose to send as they are.
  reveal: string[] = [],
) {
  const found = new Map<string, Masked>(),
    counts = new Map<string, number>(),
    clear = new Set(reveal);
  const rules: Rule[] = !settings.filter
    ? []
    : [
        ...(settings.secrets ? secrets : []),
        ...(settings.bank ? bank : []),
        ...(settings.contacts ? contacts : []),
        // Longest first: "Paul Durand" before "Paul".
        ...[...settings.words]
          .sort((a, b) => b.length - a.length)
          .map((word) => ({ kind: "Mot", pattern: whole(word, "giu") })),
        ...(settings.people ? [...people] : [])
          .filter((name) => name.trim().length > 1)
          .sort((a, b) => b.length - a.length)
          .map((name) => ({ kind: "Personne", pattern: whole(name, "gu") })),
      ];
  function replace(kind: string, value: string) {
    let item = found.get(value);
    if (!item) {
      const n = (counts.get(kind) || 0) + 1;
      counts.set(kind, n);
      item = { kind, value, mark: "⟦" + kind + " " + n + "⟧" };
      found.set(value, item);
    }
    return clear.has(value) ? value : item.mark;
  }
  function mask(text: string) {
    // What is already masked, or a stored picture, is never read again.
    let parts: { text: string; done: boolean }[] = text
      .normalize("NFC")
      .split(/(⟦[^⟧\n]*⟧|\/Notes\/\.plume-images\/[\w.]+)/)
      .map((piece, i) => ({ text: piece, done: i % 2 === 1 }));
    for (const { kind, pattern, group = 0, accept } of rules)
      parts = parts.flatMap((part) => {
        if (part.done) return [part];
        const out: typeof parts = [];
        let from = 0;
        for (const m of part.text.matchAll(pattern)) {
          const value = accept ? accept(m[group]) : m[group];
          if (!value) continue;
          const at = m.index + m[0].lastIndexOf(m[group]);
          if (at < from) continue;
          out.push(
            { text: part.text.slice(from, at), done: false },
            { text: replace(kind, value), done: true },
          );
          from = at + value.length;
        }
        out.push({ text: part.text.slice(from), done: false });
        return out;
      });
    return parts.map((p) => p.text).join("");
  }
  const key = (text: string) =>
    text.replace(/[⟦⟧[\]]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  function unmask(text: string) {
    const values = new Map(
      [...found.values()].map((item) => [key(item.mark), item.value]),
    );
    return text.replace(mark, (written, name) => values.get(key(name)) ?? written);
  }
  // Same for an answer that arrives in pieces, possibly cut inside a mark.
  function stream(emit: (text: string) => void) {
    let rest = "";
    return {
      push(chunk: string) {
        rest += chunk;
        const at = Math.max(rest.lastIndexOf("⟦"), rest.lastIndexOf("["));
        const open = at >= 0 && rest.length - at < 40 && !/[⟧\]]/.test(rest.slice(at));
        const ready = open ? rest.slice(0, at) : rest;
        rest = open ? rest.slice(at) : "";
        if (ready) emit(unmask(ready));
      },
      end() {
        if (rest) emit(unmask(rest));
        rest = "";
      },
    };
  }
  return {
    mask,
    unmask,
    stream,
    list: () => [...found.values()],
    // Marks of the text that the answer no longer contains.
    lost: (sent: string, answer: string) => {
      const kept = new Set([...answer.matchAll(mark)].map((m) => key(m[1])));
      return [...found.values()].filter(
        (item) => sent.includes(item.mark) && !kept.has(key(item.mark)),
      ).length;
    },
  };
}
