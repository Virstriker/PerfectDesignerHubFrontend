import { parseVoiceAlternatives, parseVoiceTranscript } from './voice-measurement-parser';

describe('parseVoiceTranscript', () => {
  it('parses integer and decimal numbers when no pending value exists', () => {
    expect(parseVoiceTranscript('36', false)).toEqual({
      intent: 'SET_VALUE',
      value: '36',
      confidence: 0.95,
      source: 'local'
    });

    expect(parseVoiceTranscript('14.5', false)).toEqual({
      intent: 'SET_VALUE',
      value: '14.5',
      confidence: 0.95,
      source: 'local'
    });
  });

  it('parses spoken decimals and tailoring fractions', () => {
    expect(parseVoiceTranscript('fourteen point five', false).value).toBe('14.5');
    expect(parseVoiceTranscript('six point two five', false).value).toBe('6.25');
    expect(parseVoiceTranscript('seven and a half', false).value).toBe('7.5');
    expect(parseVoiceTranscript('six and a quarter', false).value).toBe('6.25');
    expect(parseVoiceTranscript('eight three quarters', false).value).toBe('8.75');
    expect(parseVoiceTranscript('thirty six inches', false).value).toBe('36');
  });

  it('returns REPLACE_VALUE when a value is already pending', () => {
    const res = parseVoiceTranscript('15.25', true);
    expect(res.intent).toBe('REPLACE_VALUE');
    expect(res.value).toBe('15.25');
  });

  it('parses "okay 15.5" as a replacement number instead of CONFIRM', () => {
    const res = parseVoiceTranscript('okay 15.5', true);
    expect(res.intent).toBe('REPLACE_VALUE');
    expect(res.value).toBe('15.5');
  });

  it('recognizes confirmation words when no number is spoken', () => {
    expect(parseVoiceTranscript('ok', true).intent).toBe('CONFIRM');
    expect(parseVoiceTranscript('okay', true).intent).toBe('CONFIRM');
    expect(parseVoiceTranscript('O.K.', true).intent).toBe('CONFIRM');
    expect(parseVoiceTranscript('haan', true).intent).toBe('CONFIRM');
    expect(parseVoiceTranscript('yes next', true).intent).toBe('CONFIRM');
  });

  it('recognizes voice navigation and control commands', () => {
    expect(parseVoiceTranscript('skip', false).intent).toBe('SKIP');
    expect(parseVoiceTranscript('previous', true).intent).toBe('PREVIOUS');
    expect(parseVoiceTranscript('repeat', false).intent).toBe('REPEAT');
    expect(parseVoiceTranscript('clear', true).intent).toBe('CLEAR');
    expect(parseVoiceTranscript('stop', true).intent).toBe('STOP');
  });

  it('returns UNKNOWN for Hindi/Gujarati number phrases so AI fallback runs', () => {
    const res = parseVoiceTranscript('saade chaudah', false);
    expect(res.intent).toBe('UNKNOWN');
    expect(res.value).toBeNull();
  });

  it('rejects out-of-range measurements', () => {
    expect(parseVoiceTranscript('500', false).intent).toBe('UNKNOWN');
    expect(parseVoiceTranscript('0', false).intent).toBe('UNKNOWN');
  });

  it('parses common 1-10 homophones and Hindi spoken numbers', () => {
    expect(parseVoiceTranscript('tree', false).value).toBe('3');
    expect(parseVoiceTranscript('saat', false).value).toBe('7');
    expect(parseVoiceTranscript('aath', false).value).toBe('8');
    expect(parseVoiceTranscript('chhe', false).value).toBe('6');
  });

  it('picks first valid match across speech recognition alternatives', () => {
    expect(parseVoiceAlternatives(['desktop', 'ok'], true).intent).toBe('CONFIRM');
    expect(parseVoiceAlternatives(['tree', '3'], false).value).toBe('3');
    expect(parseVoiceAlternatives(['random noise', '14.5'], false)).toEqual({
      intent: 'SET_VALUE',
      value: '14.5',
      confidence: 0.95,
      source: 'local'
    });
  });

  it('strips trailing periods without breaking decimals', () => {
    expect(parseVoiceTranscript('Okay.', true).intent).toBe('CONFIRM');
    expect(parseVoiceTranscript('5.', false)).toEqual({
      intent: 'SET_VALUE',
      value: '5',
      confidence: 0.95,
      source: 'local'
    });
    expect(parseVoiceTranscript('14.5.', false).value).toBe('14.5');
  });
});
