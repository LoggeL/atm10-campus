// FTB's SNBT variant permits newline-separated entries without a comma.
// Build-time only. IDs are always strings, even if they only contain digits.
export function parseSnbt(text, file = 'SNBT') {
  let i = 0;
  const fail = why => {
    throw new SyntaxError(
      file + ':' + text.slice(0, i).split('\n').length + ': ' + why + ' near ' + text.slice(i, i + 55)
    );
  };
  const space = () => {
    while (i < text.length && /[\s,]/.test(text[i])) i++;
  };
  const quoted = () => {
    const delimiter = text[i++];
    let value = '';
    for (; i < text.length; i++) {
      const c = text[i];
      if (c === delimiter) {
        i++;
        return value;
      }
      if (c === '\\') {
        const next = text[++i];
        value += { n: '\n', t: '\t', r: '\r' }[next] ?? next;
      } else value += c;
    }
    fail('unterminated string');
  };
  const word = key => {
    const start = i;
    if (text[i] === '"' || text[i] === "'") return quoted();
    while (i < text.length && !/[\s,{}\[\]]/.test(text[i]) && !(key && text[i] === ':')) i++;
    if (start === i) fail('expected token');
    const value = text.slice(start, i);
    if (key) return value;
    if (value === 'true' || value === 'false') return value === 'true';
    if (/^[+-]?\d+(\.\d+)?([Ee][+-]?\d+)?[lsbdf]?$/i.test(value)) return Number(value.replace(/[lsbdf]$/i, ''));
    return value;
  };
  const read = () => {
    space();
    const c = text[i];
    if (c !== '{' && c !== '[') return word(false);
    const list = c === '[',
      close = list ? ']' : '}',
      result = list ? [] : Object.create(null);
    i++;
    if (list && /[BIL]/.test(text[i]) && text[i + 1] === ';') i += 2;
    space();
    while (text[i] !== close) {
      if (i >= text.length) fail('unexpected end');
      if (list) result.push(read());
      else {
        const key = word(true);
        space();
        if (text[i++] !== ':') fail('expected colon');
        result[key] = read();
      }
      space();
    }
    i++;
    return result;
  };
  const result = read();
  space();
  if (i !== text.length) fail('trailing data');
  return result;
}
