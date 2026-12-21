/**
 * js/number-converter.js
 * Number System Converter for the Chapter Learning page (CSI106 "Numbering Systems").
 *
 * Converts non-negative integers between bases 2, 8, 10 and 16 and explains every step:
 *  - base b → decimal: positional expansion  dₙ·bⁿ + … + d₀·b⁰
 *  - decimal → base b: repeated division, remainders read from bottom to top
 *  - binary ↔ octal / hex: grouping 3 or 4 bits (shortcut)
 *  - optional: two's complement of a negative decimal in 8 / 16 / 32 bits
 * Uses BigInt, so long binary strings are exact.
 *
 * window.Lib95.numberConverter = { convert(value, fromBase, toBase, opts), mount(root) }
 */
;(function () {
  'use strict';

  window.Lib95 = window.Lib95 || {};
  var R = window.Lib95.chapterRender;
  var esc = R ? R.escapeHtml : function (s) { return String(s); };

  var DIGITS = '0123456789ABCDEF';
  var BASE_NAMES = { 2: 'Binary (2)', 8: 'Octal (8)', 10: 'Decimal (10)', 16: 'Hexadecimal (16)' };
  var MAX_DIGITS = 64;

  function sub(n) { return '<sub>' + n + '</sub>'; }

  function validate(raw, base) {
    var v = String(raw || '').trim().toUpperCase().replace(/[\s_]/g, '');
    if (base === 16) v = v.replace(/^0X/, '');
    if (base === 2) v = v.replace(/^0B/, '');
    if (base === 8) v = v.replace(/^0O/, '');
    var negative = false;
    if (base === 10 && v.charAt(0) === '-') { negative = true; v = v.slice(1); }
    if (!v) return { error: 'Nhập một số.' };
    if (v.length > MAX_DIGITS) return { error: 'Số quá dài (tối đa ' + MAX_DIGITS + ' chữ số).' };
    var allowed = DIGITS.slice(0, base);
    for (var i = 0; i < v.length; i++) {
      if (allowed.indexOf(v.charAt(i)) === -1) {
        return { error: '"' + v.charAt(i) + '" không phải chữ số hợp lệ của hệ ' + base + ' (chỉ dùng ' + allowed.split('').join(', ') + ').' };
      }
    }
    return { digits: v.replace(/^0+(?=.)/, ''), negative: negative };
  }

  function toBigInt(digits, base) {
    var b = BigInt(base);
    var n = 0n;
    for (var i = 0; i < digits.length; i++) n = n * b + BigInt(DIGITS.indexOf(digits.charAt(i)));
    return n;
  }

  function fromBigInt(n, base) {
    if (n === 0n) return '0';
    var b = BigInt(base);
    var out = '';
    while (n > 0n) { out = DIGITS.charAt(Number(n % b)) + out; n = n / b; }
    return out;
  }

  function stepsToDecimal(digits, base) {
    var terms = [];
    var values = [];
    for (var i = 0; i < digits.length; i++) {
      var pow = digits.length - 1 - i;
      var d = DIGITS.indexOf(digits.charAt(i));
      terms.push(d + '×' + base + '<sup>' + pow + '</sup>');
      values.push((BigInt(d) * (BigInt(base) ** BigInt(pow))).toString());
    }
    return {
      title: 'Base ' + base + ' → decimal: positional expansion',
      lines: [
        esc(digits) + sub(base) + ' = ' + terms.join(' + '),
        '= ' + values.join(' + '),
        '= <b>' + toBigInt(digits, base).toString() + '</b>' + sub(10)
      ],
      note: 'Mỗi chữ số nhân với cơ số mũ vị trí (vị trí tính từ 0 ở bên phải).'
    };
  }

  function stepsFromDecimal(n, base) {
    var rows = [];
    var b = BigInt(base);
    var cur = n;
    if (cur === 0n) rows.push(['0', '0', '0']);
    while (cur > 0n) {
      var q = cur / b;
      var r = cur % b;
      rows.push([cur.toString(), q.toString(), DIGITS.charAt(Number(r)) + (base === 16 && r > 9n ? ' (' + r.toString() + ')' : '')]);
      cur = q;
    }
    return {
      title: 'Decimal → base ' + base + ': repeated division by ' + base,
      table: { head: ['Number', '÷ ' + base + ' = quotient', 'Remainder'], rows: rows },
      lines: ['Đọc phần dư từ dưới lên: <b>' + fromBigInt(n, base) + '</b>' + sub(base)],
      note: 'Chia liên tiếp cho ' + base + ' đến khi thương bằng 0, rồi ghép các số dư theo thứ tự ngược.'
    };
  }

  function stepsGrouping(digits, fromBase, toBase) {
    var bits = fromBase === 2 ? 0 : (fromBase === 8 ? 3 : 4);
    if (fromBase === 2) {
      var size = toBase === 8 ? 3 : 4;
      var padded = digits;
      while (padded.length % size) padded = '0' + padded;
      var groups = padded.match(new RegExp('.{' + size + '}', 'g'));
      return {
        title: 'Shortcut: group ' + size + ' bits from the right',
        lines: [
          groups.map(function (g) { return '<code>' + g + '</code>'; }).join(' '),
          groups.map(function (g) { return '<code>' + DIGITS.charAt(parseInt(g, 2)) + '</code>'; }).join(' ') + ' → <b>' + fromBigInt(toBigInt(digits, 2), toBase) + '</b>' + sub(toBase)
        ],
        note: 'Vì ' + toBase + ' = 2' + '<sup>' + size + '</sup>, mỗi nhóm ' + size + ' bit ứng với đúng một chữ số hệ ' + toBase + '.'
      };
    }
    var parts = digits.split('').map(function (ch) {
      var s = DIGITS.indexOf(ch).toString(2);
      while (s.length < bits) s = '0' + s;
      return s;
    });
    return {
      title: 'Shortcut: expand each digit into ' + bits + ' bits',
      lines: [
        digits.split('').map(function (ch, i) { return '<code>' + ch + '</code>→<code>' + parts[i] + '</code>'; }).join(' '),
        '= <b>' + fromBigInt(toBigInt(digits, fromBase), 2) + '</b>' + sub(2) + ' (bỏ các số 0 thừa bên trái)'
      ],
      note: 'Mỗi chữ số hệ ' + fromBase + ' viết thành đúng ' + bits + ' bit.'
    };
  }

  function stepsTwosComplement(abs, width) {
    var bin = fromBigInt(abs, 2);
    while (bin.length < width) bin = '0' + bin;
    var inverted = bin.split('').map(function (c) { return c === '0' ? '1' : '0'; }).join('');
    var mask = (1n << BigInt(width)) - 1n;
    var result = ((toBigInt(inverted, 2) + 1n) & mask);
    var resStr = fromBigInt(result, 2);
    while (resStr.length < width) resStr = '0' + resStr;
    return {
      title: "Two's complement (" + width + ' bits)',
      lines: [
        '1. |n| = ' + abs.toString() + ' → <code>' + bin + '</code>',
        '2. Invert every bit → <code>' + inverted + '</code>',
        '3. Add 1 → <b><code>' + resStr + '</code></b>'
      ],
      note: 'Bit đầu tiên bằng 1 cho biết đây là số âm.',
      result: resStr
    };
  }

  /**
   * @returns {{ ok: boolean, error?: string, result?: string, sections?: object[] }}
   */
  function convert(value, fromBase, toBase, opts) {
    opts = opts || {};
    fromBase = Number(fromBase);
    toBase = Number(toBase);
    if (!BASE_NAMES[fromBase] || !BASE_NAMES[toBase]) return { ok: false, error: 'Unsupported base.' };
    var v = validate(value, fromBase);
    if (v.error) return { ok: false, error: v.error };
    var n = toBigInt(v.digits, fromBase);

    if (v.negative) {
      if (toBase !== 2) return { ok: false, error: 'Số âm chỉ hỗ trợ đổi sang nhị phân bằng bù 2.' };
      var width = [8, 16, 32].indexOf(Number(opts.width)) !== -1 ? Number(opts.width) : 8;
      if (n > (1n << BigInt(width - 1))) return { ok: false, error: '-' + n.toString() + " không biểu diễn được bằng bù 2 với " + width + ' bit (nhỏ nhất là -' + (1n << BigInt(width - 1)).toString() + ').' };
      var tc = stepsTwosComplement(n, width);
      return { ok: true, result: tc.result, sections: [tc] };
    }

    var sections = [];
    if (fromBase === toBase) {
      sections.push({ title: 'Same base', lines: ['Không cần đổi: <b>' + esc(v.digits) + '</b>' + sub(toBase)] });
      return { ok: true, result: v.digits, sections: sections };
    }
    if (fromBase !== 10) sections.push(stepsToDecimal(v.digits, fromBase));
    if (toBase !== 10) sections.push(stepsFromDecimal(n, toBase));
    var groupable = (fromBase === 2 && (toBase === 8 || toBase === 16)) || (toBase === 2 && (fromBase === 8 || fromBase === 16));
    if (groupable) sections.push(stepsGrouping(v.digits, fromBase, toBase));
    return { ok: true, result: fromBigInt(n, toBase), sections: sections };
  }

  function sectionHtml(s) {
    return (
      '<section class="cl-conv-step">' +
        '<h4>' + esc(s.title) + '</h4>' +
        (s.table
          ? '<div class="cl-table-wrap"><table class="cl-md-table"><thead><tr>' + s.table.head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
            s.table.rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') +
            '</tbody></table></div>'
          : '') +
        (s.lines || []).map(function (l) { return '<p class="cl-conv-line">' + l + '</p>'; }).join('') +
        (s.note ? '<p class="cl-muted cl-small">' + s.note + '</p>' : '') +
      '</section>'
    );
  }

  function baseOptions(selected) {
    return [2, 8, 10, 16].map(function (b) {
      return '<option value="' + b + '"' + (b === selected ? ' selected' : '') + '>' + BASE_NAMES[b] + '</option>';
    }).join('');
  }

  function mount(root) {
    if (!root) return;
    root.innerHTML =
      '<form class="cl-conv-form" novalidate>' +
        '<label>Number<input name="value" value="156" autocomplete="off" spellcheck="false" inputmode="text"></label>' +
        '<label>From<select name="from">' + baseOptions(10) + '</select></label>' +
        '<button type="button" class="sub-btn-soft cl-conv-swap" data-conv-swap title="Swap bases">⇄</button>' +
        '<label>To<select name="to">' + baseOptions(2) + '</select></label>' +
        '<label class="cl-conv-width" hidden>Bits (âm → bù 2)<select name="width"><option>8</option><option>16</option><option>32</option></select></label>' +
      '</form>' +
      '<div class="cl-conv-result" aria-live="polite"></div>' +
      '<div class="cl-conv-steps"></div>';
    var form = root.querySelector('form');
    var resultBox = root.querySelector('.cl-conv-result');
    var stepsBox = root.querySelector('.cl-conv-steps');
    var widthWrap = root.querySelector('.cl-conv-width');

    function run() {
      var value = form.elements.value.value;
      var from = Number(form.elements.from.value);
      var to = Number(form.elements.to.value);
      widthWrap.hidden = !(from === 10 && to === 2 && String(value).trim().charAt(0) === '-');
      var out = convert(value, from, to, { width: form.elements.width.value });
      if (!out.ok) {
        resultBox.innerHTML = '<p class="cl-conv-error">' + esc(out.error) + '</p>';
        stepsBox.innerHTML = '';
        return;
      }
      resultBox.innerHTML = '<span class="cl-muted">Result</span><strong>' + esc(out.result) + '<sub>' + (String(value).trim().charAt(0) === '-' ? '2, bù 2' : to) + '</sub></strong>';
      stepsBox.innerHTML = out.sections.map(sectionHtml).join('');
    }
    form.addEventListener('input', run);
    form.addEventListener('change', run);
    form.addEventListener('submit', function (e) { e.preventDefault(); run(); });
    root.querySelector('[data-conv-swap]').addEventListener('click', function () {
      var from = form.elements.from.value;
      var res = resultBox.querySelector('strong');
      form.elements.from.value = form.elements.to.value;
      form.elements.to.value = from;
      if (res && res.firstChild) form.elements.value.value = res.firstChild.textContent;
      run();
    });
    run();
  }

  window.Lib95.numberConverter = { convert: convert, mount: mount };
})();
