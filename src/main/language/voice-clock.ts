// Normalize one verified Hindi clock expression for comparison only. Never edit
// the transcript or translation. Leave unrelated numbers and literals in place.
const hindi = ["", "एक", "दो", "तीन", "चार", "पांच", "छह", "सात", "आठ", "नौ", "दस", "ग्यारह"];
const english = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"];

export function compareMorningClock(source: string, output: string) {
  const times = [...source.matchAll(/(?<!\S)सुबह\s+(एक|दो|तीन|चार|पाँच|पांच|छह|सात|आठ|नौ|दस|ग्यारह|[०-९\d]{1,2})\s+बजे(?=\s|[।,.!?]|$)/gu)];
  if (times.length !== 1 || /(?:साढ़े|पौने|सवा|मिनट)/u.test(source)) return undefined;
  const raw = times[0][1].replace("पाँच", "पांच").replace(/[०-९]/gu, digit => String(digit.charCodeAt(0) - 0x966));
  const hour = Number(raw) || hindi.indexOf(raw);
  if (!english[hour]) return undefined;

  const clocks = [...output.matchAll(/(?<!\S)(?:(?:tomorrow |this |in the )?morning at )?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven)(?::00| o['’]clock)?(?:\s*a\.?m\b\.?|\s+(?:tomorrow |this |in the )?morning\b)?(?=\s|[,.!?]|$)/gi)];
  const matches = clocks.filter(clock => /\bmorning\b|a\.?m\b/i.test(clock[0]));
  if (matches.length !== 1 || /\b(?:p\.?m|evening|night|afternoon|half past|quarter past|quarter to|minutes?)\b/i.test(output))
    return null;
  const clock = matches[0];
  if ((Number(clock[1]) || english.indexOf(clock[1].toLowerCase())) !== hour) return null;
  const normalized = String(hour);
  return {
    source: source.replace(times[0][0], normalized),
    output: output.slice(0, clock.index) + normalized + output.slice(clock.index + clock[0].length),
  };
}
