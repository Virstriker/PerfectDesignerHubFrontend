export type VoiceIntent =
  | 'SET_VALUE'
  | 'CONFIRM'
  | 'REPLACE_VALUE'
  | 'SKIP'
  | 'PREVIOUS'
  | 'REPEAT'
  | 'CLEAR'
  | 'STOP'
  | 'UNKNOWN';

export interface ParsedVoiceCommand {
  intent: VoiceIntent;
  value: string | null;
  confidence: number;
  source: 'local' | 'ai';
}

const ONES: Record<string, number> = {
  zero: 0, oh: 0,
  one: 1, won: 1, wan: 1, ek: 1,
  two: 2, to: 2, too: 2, tu: 2, do: 2,
  three: 3, tree: 3, free: 3, teen: 3,
  four: 4, for: 4, fore: 4, far: 4, char: 4,
  five: 5, fine: 5, paanch: 5, panch: 5,
  six: 6, sex: 6, sicks: 6, chhe: 6, che: 6,
  seven: 7, saat: 7, sat: 7,
  eight: 8, ate: 8, hate: 8, aath: 8, aat: 8,
  nine: 9, line: 9, nau: 9,
  ten: 10, then: 10, tan: 10, das: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19
};

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90
};

const DIGIT_WORDS: Record<string, string> = {
  zero: '0', oh: '0',
  one: '1', won: '1',
  two: '2', to: '2', too: '2',
  three: '3',
  four: '4', for: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8', ate: '8',
  nine: '9'
};

const CONFIRM_PHRASES = new Set([
  'ok', 'okay', 'k', 'yes', 'yeah', 'yep', 'yup', 'done', 'next',
  'confirm', 'correct', 'right', 'save', 'haan', 'ha', 'han',
  'theek', 'thik', 'theek hai', 'thik hai', 'sahi', 'sahi hai', 'barabar'
]);

const FILLER_PREFIXES = /^(ok|okay|k|yes|yeah|yep|haan|ha|no|nahi|actually|uh|um|make it|set|replace|change to|it is|its|around)\s+/i;
const UNIT_SUFFIXES = /\b(inches|inch|in|cm)\b/g;

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/o\.k\.?/g, 'ok')
    .replace(/(\d)\s*\.\s*(\d)/g, '$1.$2')
    .replace(/[,!?]+/g, ' ')
    .replace(/\.+(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatValidMeasurement(num: number): string | null {
  if (!Number.isFinite(num) || num < 0.25 || num > 150) {
    return null;
  }
  return String(Number(num.toFixed(2)));
}

function parseWholeNumberTokens(tokens: string[]): number | null {
  if (tokens.length === 0) return null;

  // Single numeric token e.g. "36"
  if (tokens.length === 1 && /^\d+$/.test(tokens[0])) {
    return Number(tokens[0]);
  }

  let total = 0;
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t === 'hundred' && total > 0 && total < 10) {
      total *= 100;
      i++;
      continue;
    }
    if (TENS[t] !== undefined) {
      total += TENS[t];
      i++;
      if (i < tokens.length && ONES[tokens[i]] !== undefined && ONES[tokens[i]] < 10) {
        total += ONES[tokens[i]];
        i++;
      }
      continue;
    }
    if (ONES[t] !== undefined) {
      total += ONES[t];
      i++;
      continue;
    }
    return null;
  }

  return total;
}

function parseFractionOrDecimalPart(text: string): number | null {
  const cleaned = text.trim();
  if (!cleaned) return null;

  if (/^\d{1,2}$/.test(cleaned)) {
    return Number(`0.${cleaned}`);
  }

  // Spoken multi-digit decimal like "two five" -> 0.25, "five" -> 0.5, "zero five" -> 0.05
  const tokens = cleaned.split(' ').filter(Boolean);
  if (tokens.length === 1 && /^\d+$/.test(tokens[0])) {
    return Number(`0.${tokens[0]}`);
  }
  if (tokens.every(t => DIGIT_WORDS[t] !== undefined)) {
    const digits = tokens.map(t => DIGIT_WORDS[t]).join('');
    return Number(`0.${digits}`);
  }

  // e.g. "twenty five" after point -> 0.25
  const whole = parseWholeNumberTokens(tokens);
  if (whole !== null && whole >= 0 && whole < 100) {
    return Number(`0.${whole}`);
  }

  return null;
}

function tryParseSpokenNumber(input: string): string | null {
  let text = input.replace(UNIT_SUFFIXES, ' ').replace(/\s+/g, ' ').trim();

  // Strip leading polite/correction fillers iteratively ("okay 15.5" -> "15.5")
  for (let i = 0; i < 3; i++) {
    const stripped = text.replace(FILLER_PREFIXES, '').trim();
    if (stripped === text) break;
    text = stripped;
  }

  if (!text) return null;

  // 1. Direct integer or decimal number (e.g. "14.5", "7", ".5")
  const directMatch = text.match(/^(\d+(?:\.\d+)?)$/);
  if (directMatch) {
    return formatValidMeasurement(Number(directMatch[1]));
  }

  // 2. Spoken fractions: "seven and a half", "seven half", "six and a quarter", "six three quarters"
  const fractionPatterns: Array<{ regex: RegExp; frac: number }> = [
    { regex: /^(.+?)\s+(?:and\s+)?(?:a\s+)?half$/, frac: 0.5 },
    { regex: /^(.+?)\s+(?:and\s+)?(?:a\s+|one\s+)?quarter$/, frac: 0.25 },
    { regex: /^(.+?)\s+(?:and\s+)?three\s+quarters?$/, frac: 0.75 }
  ];

  for (const { regex, frac } of fractionPatterns) {
    const match = text.match(regex);
    if (match) {
      const baseTokens = match[1].trim().split(' ').filter(Boolean);
      const base = parseWholeNumberTokens(baseTokens);
      if (base !== null) {
        return formatValidMeasurement(base + frac);
      }
    }
  }

  // 3. "X point Y" or "X dot Y" (e.g., "fourteen point five", "14 point 5", "six point two five")
  const pointMatch = text.match(/^(.+?)\s+(?:point|dot)\s+(.+)$/);
  if (pointMatch) {
    const wholeTokens = pointMatch[1].trim().split(' ').filter(Boolean);
    const whole = parseWholeNumberTokens(wholeTokens);
    const dec = parseFractionOrDecimalPart(pointMatch[2]);
    if (whole !== null && dec !== null) {
      return formatValidMeasurement(whole + dec);
    }
  }

  // 4. Plain spoken number words ("thirty six", "fourteen", "two")
  const plainTokens = text.split(' ').filter(Boolean);
  const plainVal = parseWholeNumberTokens(plainTokens);
  if (plainVal !== null) {
    return formatValidMeasurement(plainVal);
  }

  return null;
}

/**
 * Deterministically parses a speech recognition transcript into a structured measurement command.
 * Returns UNKNOWN when the transcript cannot be confidently parsed locally (triggering AI fallback).
 */
export function parseVoiceTranscript(rawTranscript: string, hasPendingValue: boolean): ParsedVoiceCommand {
  const unknown: ParsedVoiceCommand = {
    intent: 'UNKNOWN',
    value: null,
    confidence: 0,
    source: 'local'
  };

  if (!rawTranscript || !rawTranscript.trim()) {
    return unknown;
  }

  const text = normalizeText(rawTranscript);
  if (!text) {
    return unknown;
  }

  // 1. Control commands
  if (/^(stop|pause|stop voice|pause voice|cancel voice|band karo)$/.test(text)) {
    return { intent: 'STOP', value: null, confidence: 0.98, source: 'local' };
  }
  if (/^(skip|pass|skip this|chhodo)$/.test(text)) {
    return { intent: 'SKIP', value: null, confidence: 0.98, source: 'local' };
  }
  if (/^(back|previous|go back|last|pichla)$/.test(text)) {
    return { intent: 'PREVIOUS', value: null, confidence: 0.98, source: 'local' };
  }
  if (/^(repeat|again|say again|dobara)$/.test(text)) {
    return { intent: 'REPEAT', value: null, confidence: 0.98, source: 'local' };
  }
  if (/^(clear|delete|erase|reset|hatao)$/.test(text)) {
    return { intent: 'CLEAR', value: null, confidence: 0.98, source: 'local' };
  }

  // 2. Numeric / decimal parsing FIRST so phrases like "okay 15.5" replace the number instead of confirming
  const parsedNumber = tryParseSpokenNumber(text);
  if (parsedNumber !== null) {
    return {
      intent: hasPendingValue ? 'REPLACE_VALUE' : 'SET_VALUE',
      value: parsedNumber,
      confidence: 0.95,
      source: 'local'
    };
  }

  // 3. Confirmation words (only when no number was present)
  if (CONFIRM_PHRASES.has(text)) {
    return { intent: 'CONFIRM', value: null, confidence: 0.96, source: 'local' };
  }

  // Also match simple "ok next", "yes ok", "ok done"
  const words = text.split(' ').filter(Boolean);
  if (words.length <= 2 && words.every(w => CONFIRM_PHRASES.has(w))) {
    return { intent: 'CONFIRM', value: null, confidence: 0.92, source: 'local' };
  }

  return unknown;
}

/**
 * Evaluates multiple SpeechRecognition alternatives in confidence order and returns
 * the first valid command/number match before falling back to UNKNOWN.
 */
export function parseVoiceAlternatives(alternatives: string[], hasPendingValue: boolean): ParsedVoiceCommand {
  for (const alt of alternatives) {
    if (!alt || !alt.trim()) continue;
    const parsed = parseVoiceTranscript(alt, hasPendingValue);
    if (parsed.intent !== 'UNKNOWN') {
      return parsed;
    }
  }
  return {
    intent: 'UNKNOWN',
    value: null,
    confidence: 0,
    source: 'local'
  };
}
