import { describe, expect, it } from 'vitest';
import { toPlainText } from './text.ts';

describe('toPlainText', () => {
  it('leaves plain text alone', () => {
    expect(toPlainText('Base hero Health increased from 120 to 200')).toBe(
      'Base hero Health increased from 120 to 200',
    );
  });

  it('keeps the words inside a tag', () => {
    expect(toPlainText('<span class="Subtitle">Hero Stats</span>')).toBe('Hero Stats');
  });

  it('strips font tags inside a sentence', () => {
    expect(
      toPlainText(
        "<font color='#e03e2e'>Damage penalty</font> changed from <font color='#e03e2e'>35/70</font> to <font color='#e03e2e'>70</font>",
      ),
    ).toBe('Damage penalty changed from 35/70 to 70');
  });

  it.each(['<br>', '<BR/>', '<br />'])('turns %s into a line break', (br) => {
    expect(toPlainText(`OLD: 125${br}NEW: 100`)).toBe('OLD: 125\nNEW: 100');
  });

  it.each(['<br>', ' <br> ', '<span class="Subtitle"></span>', '<br><br>', ''])(
    'gives an empty string for %j',
    (html) => {
      expect(toPlainText(html)).toBe('');
    },
  );

  it('drops empty lines and squeezes spaces', () => {
    expect(toPlainText('  a   b <br><br>  c  ')).toBe('a b\nc');
  });

  it('decodes entities after the tags are gone', () => {
    expect(toPlainText('Q &amp; A &lt;b&gt; &quot;x&quot; &#39;y&#39; &#x41;&nbsp;z')).toBe(
      'Q & A <b> "x" \'y\' A z',
    );
  });

  it('leaves an entity it does not know or cannot decode', () => {
    expect(toPlainText('&copy; &#99999999;')).toBe('&copy; &#99999999;');
  });
});
